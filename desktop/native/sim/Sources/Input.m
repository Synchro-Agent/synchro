// Đưa thao tác vào máy giả lập đúng đường mà cửa sổ máy giả lập của Xcode dùng: thông điệp chạm và phím gửi thẳng tới
// máy, không động tới chuột hay cửa sổ nào của máy Mac. Chữ ngoài bảng ASCII (tiếng Việt, biểu tượng cảm xúc) đi qua
// bảng nhớ tạm của riêng máy giả lập rồi dán; bảng nhớ tạm của máy Mac không bị đụng, của máy giả lập được trả lại
// như cũ.
#import "Input.h"
#import <AppKit/AppKit.h>
#import <dlfcn.h>
#import <malloc/malloc.h>

enum { DOWN = 1, UP = 2, DRAG = 6 };
static const uint32_t MAIN_DIGITIZER = 0x32, HARDWARE = 0x33;
static const uint32_t SHIFT = 0xE1, COMMAND = 0xE3;
static const double FRAME_MS = 1000.0 / 60;

/// Phím của bàn phím Mỹ cho một ký tự ASCII: mã HID, và có giữ Shift không. 0: không có phím.
static uint32_t usageOf(unichar c, BOOL *shift) {
  *shift = NO;
  if (c >= 'a' && c <= 'z') return 0x04 + (c - 'a');
  if (c >= 'A' && c <= 'Z') { *shift = YES; return 0x04 + (c - 'A'); }
  if (c >= '1' && c <= '9') return 0x1E + (c - '1');
  if (c == '0') return 0x27;
  if (c == '\n' || c == '\r') return 0x28;
  if (c == '\t') return 0x2B;
  if (c == ' ') return 0x2C;
  static const char plain[] = "-=[]\\;'`,./", upper[] = "_+{}|:\"~<>?", digit[] = "!@#$%^&*()";
  static const uint8_t code[] = {0x2D, 0x2E, 0x2F, 0x30, 0x31, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38};
  if (!c || c > 126) return 0;
  const char *p = strchr(plain, (char)c);
  if (p) return code[p - plain];
  *shift = YES;
  if ((p = strchr(upper, (char)c))) return code[p - upper];
  if ((p = strchr(digit, (char)c))) return 0x1E + (uint32_t)(p - digit);
  return 0;
}

/// Cú vuốt bắt đầu sát mép là của hệ thống (về màn hình chính, trung tâm điều khiển): máy cần biết là mép nào.
/// 1 trên, 2 trái, 3 dưới, 4 phải, tính theo màn hình cầm dọc.
static NSUInteger edgeOf(CGPoint p) {
  const double e = 0.015;
  return p.y >= 1 - e ? 3 : p.y <= e ? 1 : p.x <= e ? 2 : p.x >= 1 - e ? 4 : 0;
}

@implementation Input {
  SimDevice *_dev;
  SimHID *_hid;
  TouchMessage _touch;
  KeyMessage _key;
  ButtonMessage _button;
  UsageMessage _usage;
  mach_port_t _workspace;
  SimPasteboard *_pb;
  NSPasteboard *_board;
  NSMutableSet<NSNumber *> *_held;
  NSMutableDictionary<NSNumber *, NSArray<NSNumber *> *> *_pressed;
  BOOL _down, _two;
  CGPoint _a, _b;
  uint64_t _run;
  NSUInteger _edge;
  // Ngón ảo của bàn di.
  BOOL _scrolling;
  uint64_t _scrollTick;
  CGPoint _from;
  // Bảng nhớ tạm của máy trước khi dán, và lượt dán mới nhất.
  NSArray<NSPasteboardItem *> *_before;
  uint64_t _paste;
  // Mọi việc với bảng nhớ tạm chạy ở đây: máy có khi trả lời sau vài giây, lệnh dừng không được chờ theo.
  dispatch_queue_t _clip;
}

- (instancetype)initWithDevice:(SimDevice *)d {
  if (!(self = [super init])) return nil;
  _dev = d;
  _held = [NSMutableSet new];
  _pressed = [NSMutableDictionary new];
  _screenID = 1;
  _q = dispatch_queue_create("synchro.sim.input",
    dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0));
  _clip = dispatch_queue_create("synchro.sim.clip",
    dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0));
  _touch = (TouchMessage)dlsym(RTLD_DEFAULT, "IndigoHIDMessageForMouseNSEvent");
  _key = (KeyMessage)dlsym(RTLD_DEFAULT, "IndigoHIDMessageForKeyboardArbitrary");
  _button = (ButtonMessage)dlsym(RTLD_DEFAULT, "IndigoHIDMessageForButton");
  _usage = (UsageMessage)dlsym(RTLD_DEFAULT, "IndigoHIDMessageForHIDArbitrary");
  Class c = NSClassFromString(@"SimulatorKit.SimDeviceLegacyHIDClient");
  if ([c instancesRespondToSelector:@selector(initWithDevice:error:)]
      && [c instancesRespondToSelector:@selector(sendWithMessage:freeWhenDone:completionQueue:completion:)]) {
    NSError *e = nil;
    _hid = [(SimHID *)[c alloc] initWithDevice:d error:&e];
    if (!_hid) emitEvent(@"note", @{@"what": @"hid", @"message": e.localizedDescription ?: @""});
  }
  _touches = _hid && [self probe];
  _keys = _hid && _key != NULL;
  [self openBoard];
  // Lần hỏi đầu tiên có khi mất vài giây khi máy đang bận: hỏi ngay lúc mở, đừng để người dùng chờ ở chữ đầu tiên.
  dispatch_async(_clip, ^{ [self pull:8000 until:nil]; });
  return self;
}

/// Dựng thử một thông điệp chạm và tìm lại đúng tọa độ trong đó. Xcode đổi cách gọi hàm này thì ta biết trước khi gửi
/// một cú chạm sai chỗ vào máy.
- (BOOL)probe {
  if (!_touch) return NO;
  CGPoint p = {0.25, 0.75};
  uint8_t *m = _touch(&p, NULL, MAIN_DIGITIZER, DOWN, 0, CGSizeMake(1, 1));
  if (!m) return NO;
  size_t n = malloc_size(m);
  BOOL ok = NO;
  for (size_t i = 0; i + 16 <= MIN(n, (size_t)160) && !ok; i += 4) {
    double v[2];
    memcpy(v, m + i, 16);
    ok = v[0] == 0.25 && v[1] == 0.75;
  }
  free(m);
  return ok;
}

- (NSString *)send:(void *)m {
  // Hàm dựng thông điệp bỏ bớt lần di quá dày (hơn 60 lần một giây): không phải lỗi.
  if (!m) return nil;
  [_hid sendWithMessage:m freeWhenDone:YES completionQueue:_q completion:^(NSError *e) {
    if (e) emitEvent(@"note", @{@"what": @"send", @"message": e.localizedDescription ?: @""});
  }];
  return nil;
}

// ---- Chạm
- (uint32_t)digitizer { return _screenID == 1 ? MAIN_DIGITIZER : (0x40000000 | _screenID); }
- (NSString *)put:(NSUInteger)type a:(CGPoint)a b:(CGPoint *)b {
  _a = a;
  if (b) _b = *b;
  _two = b != NULL;
  if (!_down) _edge = edgeOf(a);
  _down = type != UP;
  return [self send:_touch(&a, b, [self digitizer], type, _edge, CGSizeMake(1, 1))];
}
static BOOL inside(CGPoint p) { return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1; }
static BOOL readPoints(NSArray *list, NSUInteger from, CGPoint *a, CGPoint *b, BOOL *two) {
  for (id v in list) if (![v isKindOfClass:NSNumber.class]) return NO;
  if (list.count != from + 2 && list.count != from + 4) return NO;
  *a = CGPointMake([list[from] doubleValue], [list[from + 1] doubleValue]);
  *two = list.count == from + 4;
  if (*two) *b = CGPointMake([list[from + 2] doubleValue], [list[from + 3] doubleValue]);
  return inside(*a) && (!*two || inside(*b));
}

- (NSString *)touch:(NSString *)phase points:(NSArray *)p {
  if (!_touches) return @"no_touch";
  CGPoint a, b;
  BOOL two;
  if (![p isKindOfClass:NSArray.class] || !readPoints(p, 0, &a, &b, &two)) return @"bad_point";
  NSUInteger type = [phase isEqual:@"down"] ? DOWN : [phase isEqual:@"up"] ? UP : DRAG;
  if (type == DOWN) {
    [self cancel];
  } else if (!_down) {
    // Ngón đã được nhấc giúp (mất quyền điều khiển, vừa hủy): phần còn lại của cú kéo bỏ qua.
    return nil;
  }
  return [self put:type a:a b:two ? &b : NULL];
}

- (void)gesture:(NSArray *)steps done:(void (^)(NSString *))done {
  if (!_touches) return done(@"no_touch");
  CGPoint a, b;
  BOOL two;
  for (NSArray *s in steps)
    if (![s isKindOfClass:NSArray.class] || !readPoints(s, 1, &a, &b, &two)) return done(@"bad_point");
  if (steps.count < 2) return done(@"bad_point");
  [self cancel];
  [self step:0 of:steps at:0 start:nowMs() run:_run done:done];
}
/// Giữa hai mốc thì chèn điểm theo nhịp 60 Hz để máy thấy một đường kéo liền, không phải một cú nhảy.
- (void)step:(NSUInteger)i of:(NSArray *)s at:(double)t start:(double)t0 run:(uint64_t)run
        done:(void (^)(NSString *))done {
  if (run != _run) return done(@"cancelled");
  NSUInteger last = s.count - 1;
  while (i < last && [s[i + 1][0] doubleValue] <= t) i++;
  CGPoint a, b, a2, b2;
  BOOL two, two2;
  readPoints(s[i], 1, &a, &b, &two);
  if (i < last) {
    readPoints(s[i + 1], 1, &a2, &b2, &two2);
    double from = [s[i][0] doubleValue], to = [s[i + 1][0] doubleValue];
    double k = to > from ? (t - from) / (to - from) : 0;
    a = CGPointMake(a.x + (a2.x - a.x) * k, a.y + (a2.y - a.y) * k);
    if (two && two2) b = CGPointMake(b.x + (b2.x - b.x) * k, b.y + (b2.y - b.y) * k);
  }
  NSUInteger type = t <= 0 ? DOWN : i == last ? UP : DRAG;
  [self put:type a:a b:two ? &b : NULL];
  NSString *phase = type == DOWN ? @"down" : type == UP ? @"up" : @"move";
  emitEvent(@"touch", @{@"phase": phase, @"p": two ? @[@(a.x), @(a.y), @(b.x), @(b.y)] : @[@(a.x), @(a.y)]});
  if (type == UP) return done(nil);
  double end = [s[last][0] doubleValue], next = MIN(end, t + FRAME_MS);
  // Đứng yên giữa hai mốc giống nhau (nhấn giữ): hẹn thẳng tới mốc sau, khỏi gửi lại cùng một điểm.
  if (i < last && CGPointEqualToPoint(a, a2) && (!two || CGPointEqualToPoint(b, b2))) next = [s[i + 1][0] doubleValue];
  double wait = MAX(0, t0 + next - nowMs());
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(wait * 1e6)), _q, ^{
    [self step:i of:s at:next start:t0 run:run done:done];
  });
}

- (void)scroll:(CGPoint)at by:(CGPoint)d {
  if (!_touches || !inside(at)) return;
  if (!_scrolling) {
    [self cancel];
    _from = at;
    _scrolling = YES;
    [self put:DOWN a:at b:NULL];
  }
  CGPoint p = {_a.x + d.x, _a.y + d.y};
  // Ngón ảo tới mép màn hình: nhấc lên và đặt lại chỗ con trỏ, như người ta vuốt thêm một lần nữa.
  if (!inside(p)) {
    [self put:UP a:_a b:NULL];
    [self put:DOWN a:_from b:NULL];
    p = CGPointMake(MIN(MAX(_from.x + d.x, 0), 1), MIN(MAX(_from.y + d.y, 0), 1));
  }
  [self put:DRAG a:p b:NULL];
  uint64_t tick = ++_scrollTick;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 90 * NSEC_PER_MSEC), _q, ^{
    if (!self->_scrolling || tick != self->_scrollTick) return;
    self->_scrolling = NO;
    [self put:UP a:self->_a b:NULL];
  });
}

- (void)cancel {
  _run++;
  _scrolling = NO;
  if (_down) {
    CGPoint b = _b;
    [self put:UP a:_a b:_two ? &b : NULL];
  }
  for (NSNumber *k in [_held copy]) [self key:k.unsignedIntValue down:NO];
  for (NSArray<NSNumber *> *b in _pressed.allValues)
    [self button:b[0].unsignedIntValue usage:b[1].unsignedIntValue down:NO];
}

// ---- Phím, chữ
- (NSString *)key:(uint32_t)usage down:(BOOL)down {
  if (!_keys) return @"no_keys";
  if (!usage || usage > 0xE7) return @"bad_key";
  if (down) [_held addObject:@(usage)];
  else [_held removeObject:@(usage)];
  return [self send:_key(usage, down ? 1 : 2)];
}
- (void)press:(uint32_t)usage with:(uint32_t)mod {
  if (mod) [self key:mod down:YES];
  [self key:usage down:YES];
  [self key:usage down:NO];
  if (mod) [self key:mod down:NO];
}

- (void)openBoard {
  Class listener = NSClassFromString(@"SimPasteboardPlus.SimPasteboardInterfaceListener");
  Class c = NSClassFromString(@"SimPasteboardPlus.SimPasteboardInterface");
  if (![_dev respondsToSelector:@selector(lookup:error:)] ||
      ![listener respondsToSelector:@selector(machServiceName)] || ![c instancesRespondToSelector:@selector(push)]
      || ![c instancesRespondToSelector:@selector(pull)]
      || ![c instancesRespondToSelector:@selector(initWithConnectingToPort:managingPasteboard:delegate:delegateQueue:)])
    return;
  NSError *e = nil;
  mach_port_t port = [_dev lookup:[(id)listener machServiceName] error:&e];
  if (port == MACH_PORT_NULL) {
    emitEvent(@"note", @{@"what": @"board", @"message": e.localizedDescription ?: @""});
    return;
  }
  // Bảng riêng của tiến trình này: bảng nhớ tạm của người dùng trên máy Mac không bị đọc hay ghi.
  _board = [NSPasteboard pasteboardWithUniqueName];
  // Hàng đợi riêng cho lời báo: hàng đợi chính có lúc đứng chờ bảng nhớ tạm trả lời.
  _pb = [(SimPasteboard *)[c alloc] initWithConnectingToPort:port managingPasteboard:_board delegate:self
                                               delegateQueue:dispatch_get_global_queue(QOS_CLASS_UTILITY, 0)];
  _pasteboard = _pb != nil;
}
- (void)simPasteboardDidLoseConnection:(__unused id)b {
  dispatch_async(_clip, ^{
    self->_pb = nil;
    self->_before = nil;
  });
}
- (void)simPasteboardDidChangeAutoNotifyState:(__unused id)a forPasteboard:(__unused id)b toStatus:(__unused BOOL)c {}

/// Lấy bảng nhớ tạm của máy về bảng riêng. Lệnh đi theo thứ tự trên một kết nối, nên lấy về được chữ vừa đẩy nghĩa là
/// máy đã nhận nó.
- (BOOL)pull:(double)ms until:(NSString *)want {
  double end = nowMs() + ms;
  while (nowMs() < end) {
    NSInteger was = _board.changeCount;
    [_pb pull];
    while (_board.changeCount == was && nowMs() < end) usleep(1000);
    if (_board.changeCount == was) return NO;
    if (!want || [[_board stringForType:NSPasteboardTypeString] isEqual:want]) return YES;
  }
  return NO;
}
static NSArray *copyItems(NSPasteboard *b) {
  NSMutableArray *out = [NSMutableArray new];
  for (NSPasteboardItem *i in b.pasteboardItems) {
    NSPasteboardItem *n = [NSPasteboardItem new];
    for (NSString *t in i.types) {
      NSData *d = [i dataForType:t];
      if (d) [n setData:d forType:t];
    }
    [out addObject:n];
  }
  return out;
}
/// Đặt chữ vào bảng nhớ tạm của máy. Chạy trên _clip.
- (BOOL)load:(NSString *)s {
  if (!_pb) [self openBoard];
  if (!_pb) return NO;
  _paste++;
  if (!_before && [self pull:400 until:nil]) _before = copyItems(_board);
  // Lần hỏi trước trả lời muộn sẽ ghi đè lên chữ vừa đặt, và máy nhận nhầm chữ cũ: thấy không phải chữ của mình thì
  // đẩy lại.
  BOOL ok = NO;
  for (double end = nowMs() + 8000; !ok && nowMs() < end;) {
    [_board clearContents];
    [_board setString:s forType:NSPasteboardTypeString];
    [_pb push];
    ok = [self pull:700 until:s];
  }
  return ok;
}

/// Trả lại bảng nhớ tạm khi app đã đọc xong và không còn chữ nào đang gõ tiếp. Chạy trên _clip.
- (void)giveBack {
  uint64_t mine = _paste;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 1200 * NSEC_PER_MSEC), _clip, ^{
    if (mine != self->_paste || !self->_pb) return;
    NSArray *old = self->_before;
    self->_before = nil;
    [self->_board clearContents];
    if (old.count) [self->_board writeObjects:old];
    [self->_pb push];
  });
}

- (void)text:(NSString *)s paste:(BOOL)paste erase:(NSUInteger)erase done:(void (^)(NSString *))done {
  if (!_keys) return done(@"no_keys");
  for (NSUInteger i = 0; i < MIN(erase, 200u); i++) [self press:0x2A with:0];
  BOOL shift;
  for (NSUInteger i = 0; i < s.length && !paste; i++) paste = !usageOf([s characterAtIndex:i], &shift);
  uint64_t run = _run;
  if (!paste) return [self keysFor:s from:0 run:run done:done];
  // Dòng cuối là phím Return: người dùng muốn gửi đi, không phải chèn thêm một dòng.
  BOOL enter = [s hasSuffix:@"\n"];
  NSString *body = enter ? [s substringToIndex:s.length - 1] : s;
  dispatch_async(_clip, ^{
    id was = self.typed ? self.typed() : NSNull.null;
    // App đang bận chưa trả lời: chưa biết ô đang có gì thì không biết được chữ đã vào hay chưa.
    for (double end = nowMs() + 5000; !was && nowMs() < end && run == self->_run; usleep(50000)) was = self.typed();
    if (!was) {
      dispatch_async(self->_q, ^{ done(run == self->_run ? @"not_typed" : @"cancelled"); });
      return;
    }
    BOOL ok = [self load:body];
    dispatch_async(self->_q, ^{
      // Bấm Dừng hay chạm vào máy trong lúc chờ: chữ chưa vào ô nào, và không được bấm gửi.
      if (run != self->_run || !ok) {
        dispatch_async(self->_clip, ^{ [self giveBack]; });
        return done(ok ? @"cancelled" : @"no_paste");
      }
      [self press:0x19 with:COMMAND];
      dispatch_async(self->_clip, ^{
        BOOL in = [self landed:body after:was run:run];
        [self giveBack];
        dispatch_async(self->_q, ^{
          if (run != self->_run) return done(@"cancelled");
          // Bấm gửi khi chữ chưa vào là gửi đi một ô trống.
          if (!in) return done(@"not_typed");
          if (!enter) return done(nil);
          [self press:0x28 with:0];
          done(nil);
        });
      });
    });
  });
}
/// App đọc bảng nhớ tạm ở nhịp của nó, máy Mac bận thì mất vài giây: chờ chữ hiện trong ô rồi mới cho lần dán sau thay
/// bảng, nếu không hai lần dán liền nhau ra cùng một chữ. NO: ô không hề đổi.
- (BOOL)landed:(NSString *)s after:(id)was run:(uint64_t)run {
  // Ô mật khẩu hay ô không cho đọc: không có gì để đối chiếu.
  if (![was isKindOfClass:NSString.class]) {
    usleep(250000);
    return YES;
  }
  double from = nowMs();
  for (; nowMs() < from + 12000 && run == _run; usleep(8000)) {
    id now = self.typed();
    if (![now isKindOfClass:NSString.class]) continue;
    BOOL in = [now localizedStandardContainsString:s];
    if (in && ![now isEqual:was]) return YES;
    // App có thể tự sửa chữ vừa dán, hoặc chữ mới trùng chữ cũ: quá một nhịp thì một trong hai dấu hiệu là đủ.
    if (nowMs() > from + 900 && (in || ![now isEqual:was])) return YES;
  }
  return NO;
}
/// Từng cụm phím, nghỉ giữa chừng: app kịp nhận, và lệnh dừng chen vào được.
- (void)keysFor:(NSString *)s from:(NSUInteger)i run:(uint64_t)run done:(void (^)(NSString *))done {
  if (run != _run) return done(@"cancelled");
  for (NSUInteger n = 0; n < 4 && i < s.length; n++, i++) {
    BOOL shift;
    uint32_t u = usageOf([s characterAtIndex:i], &shift);
    [self press:u with:shift ? SHIFT : 0];
  }
  if (i >= s.length) return done(nil);
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 12 * NSEC_PER_MSEC), _q, ^{
    [self keysFor:s from:i run:run done:done];
  });
}

// ---- Nút cứng, xoay
- (NSString *)button:(uint32_t)page usage:(uint32_t)usage down:(BOOL)down {
  if (!_hid) return @"no_button";
  NSNumber *which = @((uint64_t)page << 32 | usage);
  _pressed[which] = down ? @[@(page), @(usage)] : nil;
  uint32_t dir = down ? 1 : 2;
  // Ba nút hệ thống có mã riêng từ trước; các nút còn lại đi theo mã HID ghi trong hồ sơ của loại máy.
  int own = page == 0x0C ? (usage == 0x40 ? 0 : usage == 0x30 ? 1 : usage == 0x95 ? 0xBB8 : -1) : -1;
  if (own >= 0) {
    if (!_button) return @"no_button";
    return [self send:_button((uint32_t)own, dir, HARDWARE)];
  }
  if (!_usage) return @"no_button";
  return [self send:_usage(HARDWARE, page, usage, dir)];
}

- (NSString *)rotate:(uint32_t)o {
  if (o < 1 || o > 4) return @"bad_rotate";
  if (_workspace == MACH_PORT_NULL) {
    if (![_dev respondsToSelector:@selector(lookup:error:)]) return @"no_rotate";
    _workspace = [_dev lookup:@"PurpleWorkspacePort" error:nil];
    if (_workspace == MACH_PORT_NULL) return @"no_rotate";
  }
  // Sự kiện "đổi hướng máy" của hệ thống: loại 50, bốn byte dữ liệu là UIDeviceOrientation.
  union { mach_msg_header_t head; uint32_t w[28]; } m = {0};
  m.head.msgh_bits = MACH_MSGH_BITS(MACH_MSG_TYPE_COPY_SEND, 0);
  m.head.msgh_size = 108;
  m.head.msgh_remote_port = _workspace;
  m.head.msgh_id = 0x7B;
  m.w[6] = 50 | 0x20000;
  m.w[18] = 4;
  m.w[19] = o;
  kern_return_t k = mach_msg(&m.head, MACH_SEND_MSG | MACH_SEND_TIMEOUT, 108, 0, MACH_PORT_NULL, 500, MACH_PORT_NULL);
  if (k == KERN_SUCCESS) return nil;
  // Cổng cũ: màn hình chính của máy vừa khởi động lại.
  _workspace = MACH_PORT_NULL;
  return @"no_rotate";
}
@end
