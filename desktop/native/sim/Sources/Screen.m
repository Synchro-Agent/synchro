// Hình sống: mỗi lần máy vẽ xong một khung thì nén khung mới nhất và gửi đi. Đầu xem phải nhận lại từng khung (ack):
// đầu xem chậm thì bỏ bớt khung trước khi nén, không dồn lại thành trễ. Màn hình đứng yên thì không chạy gì.
#import "Screen.h"
#import <VideoToolbox/VideoToolbox.h>

// Bốn khung chưa được nhận là đủ bù thời gian nén và giải nén ở 60 khung một giây.
static const uint32_t CREDIT = 4;
// Đầu xem im lặng quá lâu (trang bị che, vừa tải lại): coi như đã nhận hết để hình không kẹt mãi.
static const double STALE_MS = 1500;
static const size_t CELL_W = 96, CELL_H = 208;

@interface Calm : NSObject
@property double quiet, start, end, moved;
@property(copy) void (^done)(BOOL, double);
@end
@implementation Calm
@end

@implementation Screen {
  SimDevice *_dev;
  id<SimScreen> _scr;
  NSUUID *_uuid;
  IOSurface *_surface;
  CVPixelBufferRef _px;
  Encoder *_enc;
  BOOL _on, _dirty, _key, _late;
  double _gap, _last, _sent;
  uint32_t _seq, _acked, _ui;
  dispatch_source_t _poll, _calmTimer;
  uint32_t _seed;
  NSMutableArray<Calm *> *_calm;
  VTPixelTransferSessionRef _shrink;
  CVPixelBufferRef _small;
  uint8_t *_ref;
  double _handsUntil;
  BOOL _guarding;
}
- (void)dealloc {
  if (_px) CVPixelBufferRelease(_px);
  if (_small) CVPixelBufferRelease(_small);
  if (_shrink) CFRelease(_shrink);
  free(_ref);
}

- (instancetype)initWithDevice:(SimDevice *)d {
  if ((self = [super init])) {
    _dev = d;
    _q = dispatch_queue_create("synchro.sim.screen",
      dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0));
    _calm = [NSMutableArray new];
    _enc = [Encoder new];
    _gap = 1000.0 / 60;
    _source = @"";
    __weak Screen *me = self;
    _enc.onFrame = ^(FrameHead h, NSData *b) {
      if (b) return emitFrame(h, b);
      Screen *s = me;
      if (s) dispatch_async(s.q, ^{ [s lost:h.seq]; });
    };
  }
  return self;
}

// ---- Nối vào màn hình của máy
- (id<SimScreen>)find {
  id<SimScreen> best = nil;
  uint32_t bestId = UINT32_MAX;
  BOOL bestLit = NO;
  for (id<SimPort> p in [(id<SimPort>)_dev.io ioPorts]) {
    if (![p respondsToSelector:@selector(descriptor)]) continue;
    id<SimScreen> d = [p descriptor];
    if (![d respondsToSelector:@selector(framebufferSurface)] || !d.framebufferSurface) continue;
    BOOL known = [d respondsToSelector:@selector(screenProperties)];
    id<SimScreenProps> s = known ? d.screenProperties : nil;
    // Loại 0 là màn hình gắn liền máy; màn hình ngoài, CarPlay không phải cái người dùng đang cầm.
    if (s && [s respondsToSelector:@selector(screenType)] && s.screenType != 0) continue;
    uint32_t sid = [s respondsToSelector:@selector(screenID)] ? s.screenID : 1;
    BOOL lit = ![s respondsToSelector:@selector(powerState)] || s.powerState != 0;
    if (!best || (lit && !bestLit) || (lit == bestLit && sid < bestId)) {
      best = d;
      bestId = sid;
      bestLit = lit;
    }
  }
  _screenID = best ? bestId : 0;
  return best;
}

static uint32_t uiOf(id<SimScreenProps> p) {
  return [p respondsToSelector:@selector(uiOrientation)] ? p.uiOrientation : 1;
}
- (BOOL)attach {
  _scr = [self find];
  if (!_scr) return NO;
  _uuid = [NSUUID UUID];
  __weak Screen *me = self;
  void (^frame)(void) = ^{ [me painted]; };
  void (^surfaces)(IOSurface *, IOSurface *) = ^(IOSurface *a, __unused IOSurface *b) {
    [me take:a];
    [me painted];
  };
  [self take:_scr.framebufferSurface];
  if ([_scr respondsToSelector:@selector(registerScreenCallbacksWithUUID:callbackQueue:frameCallback:
                                         surfacesChangedCallback:propertiesChangedCallback:)]) {
    _source = @"screen";
    [self setUi:[_scr respondsToSelector:@selector(screenProperties)] ? uiOf(_scr.screenProperties) : 1];
    [_scr registerScreenCallbacksWithUUID:_uuid callbackQueue:_q frameCallback:frame surfacesChangedCallback:surfaces
                propertiesChangedCallback:^(id<SimScreenProps> p) { [me turned:uiOf(p)]; }];
  } else if ([_scr respondsToSelector:@selector(registerCallbackWithUUID:damageRectanglesCallback:)]) {
    _source = @"damage";
    dispatch_queue_t q = _q;
    [_scr registerCallbackWithUUID:_uuid damageRectanglesCallback:^(__unused NSArray *r) { dispatch_async(q, frame); }];
    if ([_scr respondsToSelector:@selector(registerCallbackWithUUID:ioSurfacesChangeCallback:)])
      [_scr registerCallbackWithUUID:_uuid ioSurfacesChangeCallback:^(IOSurface *a, IOSurface *b) {
        dispatch_async(q, ^{ surfaces(a, b); });
      }];
  } else {
    _source = @"poll";
  }
  return YES;
}

- (void)detach {
  [self stopPoll];
  if (_scr && _uuid) {
    if ([_source isEqual:@"screen"]) [_scr unregisterScreenCallbacksWithUUID:_uuid];
    if ([_source isEqual:@"damage"]) {
      [_scr unregisterDamageRectanglesCallbackWithUUID:_uuid];
      if ([_scr respondsToSelector:@selector(unregisterIOSurfacesChangeCallbackWithUUID:)])
        [_scr unregisterIOSurfacesChangeCallbackWithUUID:_uuid];
    }
  }
  _scr = nil;
  _uuid = nil;
  [self take:nil];
  [_enc close];
  for (Calm *c in [_calm copy]) c.done(NO, nowMs() - c.start);
  [_calm removeAllObjects];
  [self calmTick];
}

- (void)take:(IOSurface *)s {
  if (_px) CVPixelBufferRelease(_px);
  _px = NULL;
  _surface = s;
  if (s) CVPixelBufferCreateWithIOSurface(NULL, (__bridge IOSurfaceRef)s, NULL, &_px);
}

// Hướng giao diện: 1 dọc, 2 dọc ngược, 3 và 4 nằm ngang. Góc là chiều kim đồng hồ, đúng như cầm máy trên tay.
- (void)setUi:(uint32_t)o {
  _ui = o;
  _turn = o == 2 ? 180 : o == 3 ? 90 : o == 4 ? 270 : 0;
}
- (void)turned:(uint32_t)o {
  if (o == _ui) return;
  [self setUi:o];
  emitEvent(@"turn", @{@"turn": @(_turn)});
  [self painted];
}
- (void)setTurn:(uint16_t)t {
  if (t == _turn) return;
  _turn = t;
  emitEvent(@"turn", @{@"turn": @(t)});
  [self painted];
}

- (Json *)info {
  return @{@"w": @(_surface.width), @"h": @(_surface.height), @"id": @(_screenID), @"turn": @(_turn),
           @"source": _source};
}

// ---- Gửi khung
- (void)view:(BOOL)on max:(uint32_t)max fps:(double)fps {
  _enc.maxSide = max;
  _gap = 1000.0 / MIN(MAX(fps, 1), 120);
  if (on) [self requestKey];
  _on = on;
  if (on && [_source isEqual:@"poll"]) [self startPoll];
  if (!on) {
    [self stopPoll];
    [_enc close];
  }
  [self painted];
}
- (void)requestKey {
  _key = _dirty = YES;
  // Đầu xem mới hay vừa làm lại: những khung gửi trước đó sẽ không bao giờ được nhận.
  _acked = _seq;
  [self pump];
}
- (void)ack:(uint32_t)seq {
  if ((int32_t)(seq - _acked) > 0) _acked = seq;
  [self pump];
}
- (void)lost:(uint32_t)seq {
  _key = _dirty = YES;
  [self ack:seq];
}
- (void)painted {
  _dirty = YES;
  if (_calm.count) [self compare];
  [self pump];
}
- (void)pump {
  if (!_on || !_dirty || !_px || _late) return;
  double now = nowMs();
  if (_seq - _acked >= CREDIT) {
    if (now - _sent < STALE_MS) return [self later:STALE_MS - (now - _sent)];
    _acked = _seq;
    _key = YES;
  }
  // Máy vẽ theo nhịp 60 Hz riêng: chừa hai mili giây để không bỏ nhầm khung tới sớm.
  double wait = _last + _gap - 2 - now;
  if (wait > 0) return [self later:wait];
  _dirty = NO;
  _last = _sent = now;
  _seed = _surface.seed;
  BOOL key = _key;
  _key = NO;
  if (![_enc encode:_px turn:_turn seq:++_seq key:key]) {
    _acked = _seq;
    _key = _dirty = YES;
    [self later:50];
  }
}
- (void)later:(double)ms {
  _late = YES;
  __weak Screen *me = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(ms * 1e6)), _q, ^{
    Screen *s = me;
    if (!s) return;
    s->_late = NO;
    [s pump];
  });
}

/// Tay đang chạm mà lâu không có hình: so số hiệu của bề mặt, lời báo khung bị lỡ thì tự lấy khung mới.
- (void)handsOn {
  _handsUntil = nowMs() + 1000;
  if (_guarding || !_on) return;
  _guarding = YES;
  [self guard];
}
- (void)guard {
  __weak Screen *me = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC), _q, ^{
    Screen *s = me;
    if (!s) return;
    if (!s->_on || !s->_scr || nowMs() > s->_handsUntil) {
      s->_guarding = NO;
      return;
    }
    double quiet = nowMs() - s->_last;
    if (quiet > 300 && !s->_dirty && [s fresh]) {
      emitEvent(@"note", @{@"what": @"frame_missed", @"ms": @(round(quiet))});
      [s painted];
    }
    [s guard];
  });
}
/// Bề mặt đang hiện khác với khung gửi gần nhất.
- (BOOL)fresh {
  IOSurface *now = _scr.framebufferSurface;
  if (!now) return NO;
  if (IOSurfaceGetID((__bridge IOSurfaceRef)now) != IOSurfaceGetID((__bridge IOSurfaceRef)_surface)) [self take:now];
  else if (now.seed == _seed) return NO;
  _seed = now.seed;
  return YES;
}

// Xcode lạ không báo khung nào: xem số hiệu của bề mặt, chỉ tốn một lần đọc bộ nhớ mỗi nhịp.
- (void)startPoll {
  if (_poll) return;
  _poll = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _q);
  dispatch_source_set_timer(_poll, DISPATCH_TIME_NOW, 16 * NSEC_PER_MSEC, 4 * NSEC_PER_MSEC);
  __weak Screen *me = self;
  dispatch_source_set_event_handler(_poll, ^{
    Screen *s = me;
    if (s && [s fresh]) [s painted];
  });
  dispatch_resume(_poll);
}
- (void)stopPoll {
  if (_poll) dispatch_source_cancel(_poll);
  _poll = nil;
}

- (NSData *)still:(size_t)max points:(CGSize)points png:(BOOL)png {
  if (!_px) return nil;
  double w = points.width > 0 ? points.width : _surface.width, h = points.height > 0 ? points.height : _surface.height;
  double k = max ? MIN(1, max / MAX(w, h)) : 1;
  size_t a = (size_t)lround(w * k), b = (size_t)lround(h * k);
  CVPixelBufferRef copy = [self snapshot];
  if (!copy) return nil;
  NSData *out = _turn % 180 ? stillImage(copy, _turn, b, a, png, 0.8) : stillImage(copy, _turn, a, b, png, 0.8);
  CVPixelBufferRelease(copy);
  return out;
}
/// Bản riêng của hình đang hiện. Máy có thể vẽ đè đúng lúc đang chép (hình bị cắt ngang giữa hai khung): số hiệu của
/// bề mặt đổi trong lúc chép thì chép lại.
- (CVPixelBufferRef)snapshot CF_RETURNS_RETAINED {
  if (!_shrink && VTPixelTransferSessionCreate(NULL, &_shrink) != noErr) return NULL;
  CVPixelBufferRef out = NULL;
  if (CVPixelBufferCreate(NULL, _surface.width, _surface.height, kCVPixelFormatType_32BGRA,
      (__bridge CFDictionaryRef)@{(id)kCVPixelBufferIOSurfacePropertiesKey: @{}}, &out)
      != kCVReturnSuccess) return NULL;
  for (int i = 0; i < 4; i++) {
    uint32_t seed = _surface.seed;
    if (VTPixelTransferSessionTransferImage(_shrink, _px, out) != noErr) {
      CVPixelBufferRelease(out);
      return NULL;
    }
    if (_surface.seed == seed) break;
  }
  return out;
}

// ---- Chờ màn hình lặng: so bản thu nhỏ của độ sáng. Con trỏ nhấp nháy hay vòng quay chờ chỉ đổi vài ô, không tính.
- (BOOL)shrink:(uint8_t *)out {
  if (!_px) return NO;
  if (!_shrink && VTPixelTransferSessionCreate(NULL, &_shrink) != noErr) return NO;
  if (!_small && CVPixelBufferCreate(NULL, CELL_W, CELL_H, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
      (__bridge CFDictionaryRef)@{(id)kCVPixelBufferIOSurfacePropertiesKey: @{}}, &_small) != kCVReturnSuccess)
    return NO;
  if (VTPixelTransferSessionTransferImage(_shrink, _px, _small) != noErr) return NO;
  CVPixelBufferLockBaseAddress(_small, kCVPixelBufferLock_ReadOnly);
  const uint8_t *p = CVPixelBufferGetBaseAddressOfPlane(_small, 0);
  size_t row = CVPixelBufferGetBytesPerRowOfPlane(_small, 0);
  for (size_t y = 0; y < CELL_H; y++) memcpy(out + y * CELL_W, p + y * row, CELL_W);
  CVPixelBufferUnlockBaseAddress(_small, kCVPixelBufferLock_ReadOnly);
  return YES;
}
- (void)compare {
  static uint8_t now[96 * 208];
  if (![self shrink:now]) return;
  size_t hit = 0;
  for (size_t i = 0; i < CELL_W * CELL_H; i++) hit += abs((int)now[i] - (int)_ref[i]) > 10;
  if (hit * 250 < CELL_W * CELL_H) return;
  memcpy(_ref, now, CELL_W * CELL_H);
  for (Calm *c in _calm) c.moved = nowMs();
}
- (void)settle:(double)quiet timeout:(double)timeout done:(void (^)(BOOL, double))done {
  if (!_ref) _ref = calloc(CELL_W, CELL_H);
  if (!_calm.count) [self shrink:_ref];
  Calm *c = [Calm new];
  c.start = c.moved = nowMs();
  c.quiet = quiet;
  c.end = c.start + timeout;
  c.done = done;
  [_calm addObject:c];
  if (_calmTimer) return;
  _calmTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _q);
  dispatch_source_set_timer(_calmTimer, DISPATCH_TIME_NOW, 25 * NSEC_PER_MSEC, 5 * NSEC_PER_MSEC);
  __weak Screen *me = self;
  dispatch_source_set_event_handler(_calmTimer, ^{ [me calmTick]; });
  dispatch_resume(_calmTimer);
}
- (void)calmTick {
  double now = nowMs();
  for (Calm *c in [_calm copy]) {
    BOOL calm = now - c.moved >= c.quiet;
    if (!calm && now < c.end) continue;
    [_calm removeObject:c];
    c.done(calm, now - c.start);
  }
  if (_calm.count || !_calmTimer) return;
  dispatch_source_cancel(_calmTimer);
  _calmTimer = nil;
}
@end
