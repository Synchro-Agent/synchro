// Đọc cây giao diện qua cầu trợ năng có sẵn của macOS (thứ Accessibility Inspector dùng cho máy giả lập). Mỗi thuộc
// tính là một lượt hỏi sang máy nên chỉ hỏi những gì model cần, có giới hạn số phần tử và thời gian: app đang bận thì
// trả phần đã đọc được chứ không treo.
#import "Tree.h"
#import <AppKit/AppKit.h>
#import <dlfcn.h>

static NSString *const TOKEN = @"synchro";

@implementation Tree {
  SimDevice *_dev;
  AXTranslator *_ax;
  dispatch_queue_t _wait;
  double _end;
}

- (instancetype)initWithDevice:(SimDevice *)d {
  if (!(self = [super init])) return nil;
  _dev = d;
  _q = dispatch_queue_create("synchro.sim.tree", DISPATCH_QUEUE_SERIAL);
  _wait = dispatch_queue_create("synchro.sim.tree.reply", DISPATCH_QUEUE_SERIAL);
  dlopen("/System/Library/PrivateFrameworks/AccessibilityPlatformTranslation.framework/"
         "AccessibilityPlatformTranslation", RTLD_NOW);
  Class c = NSClassFromString(@"AXPTranslator");
  if (![c respondsToSelector:@selector(sharedInstance)]
      || ![d respondsToSelector:@selector(sendAccessibilityRequestAsync:completionQueue:completionHandler:)])
    return self;
  _ax = [(Class)c sharedInstance];
  for (NSString *s in @[@"setBridgeTokenDelegate:", @"setSupportsDelegateTokens:", @"setAccessibilityEnabled:",
                        @"frontmostApplicationWithDisplayId:bridgeDelegateToken:",
                        @"macPlatformElementFromTranslation:"])
    if (![_ax respondsToSelector:NSSelectorFromString(s)]) return self;
  _ax.bridgeTokenDelegate = self;
  _ax.supportsDelegateTokens = YES;
  _ax.accessibilityEnabled = YES;
  _ready = YES;
  return self;
}

// ---- Cầu nối gọi lại các hàm này khi cần hỏi máy
- (id)accessibilityTranslationDelegateBridgeCallbackWithToken:(__unused NSString *)t {
  __weak Tree *me = self;
  return ^id(id request) {
    Tree *s = me;
    __block id got = nil;
    double left = s ? s->_end - nowMs() : 0;
    if (left > 0) {
      dispatch_semaphore_t done = dispatch_semaphore_create(0);
      [s->_dev sendAccessibilityRequestAsync:request completionQueue:s->_wait completionHandler:^(id r) {
        got = r;
        dispatch_semaphore_signal(done);
      }];
      dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(MIN(left, 3000) * 1e6)));
    }
    return got ?: [(Class)NSClassFromString(@"AXPTranslatorResponse") emptyResponse];
  };
}
- (CGRect)accessibilityTranslationConvertPlatformFrameToSystem:(CGRect)f withToken:(__unused NSString *)t { return f; }
- (id)accessibilityTranslationRootParentWithToken:(__unused NSString *)t { return nil; }

static void own(id el) {
  if (![el respondsToSelector:@selector(translation)]) return;
  AXTranslation *t = [el performSelector:@selector(translation)];
  t.bridgeDelegateToken = TOKEN;
}
static NSString *text(id v) {
  if ([v isKindOfClass:NSAttributedString.class]) v = [(NSAttributedString *)v string];
  if ([v isKindOfClass:NSNumber.class]) v = [v stringValue];
  if (![v isKindOfClass:NSString.class]) return @"";
  NSString *s = v;
  return s.length > 400 ? [s substringWithRange:[s rangeOfComposedCharacterSequencesForRange:NSMakeRange(0, 400)]] : s;
}

- (NSAccessibilityElement *)front:(int *)pid {
  AXTranslation *t = [_ax frontmostApplicationWithDisplayId:0 bridgeDelegateToken:TOKEN];
  if (!t) return nil;
  t.bridgeDelegateToken = TOKEN;
  if (pid) *pid = t.pid;
  return [_ax macPlatformElementFromTranslation:t];
}

/// Một phần tử để gửi đi; nil khi nó không nói gì với người dùng.
static Json *entry(NSAccessibilityElement *e) {
  NSRect f = e.accessibilityFrame;
  NSString *l = text(e.accessibilityLabel), *i = text(e.accessibilityIdentifier), *role = text(e.accessibilityRole);
  NSString *s = text(e.accessibilitySubrole);
  // Ô mật khẩu: không đọc giá trị, kể cả dấu chấm (lộ độ dài).
  BOOL secret = [s isEqual:NSAccessibilitySecureTextFieldSubrole];
  NSString *v = secret ? @"" : text(e.accessibilityValue);
  if (!(l.length || i.length || v.length) || f.size.width <= 0 || f.size.height <= 0) return nil;
  return @{@"r": role, @"s": s, @"l": l, @"v": v, @"i": i, @"on": @(e.isAccessibilityEnabled),
    @"f": @[@(round(f.origin.x)), @(round(f.origin.y)), @(round(f.size.width)), @(round(f.size.height))]};
}
- (void)walk:(NSAccessibilityElement *)el depth:(int)depth max:(NSUInteger)max into:(NSMutableArray *)list {
  if (depth > 40) return;
  for (id c in el.accessibilityChildren) {
    if (list.count >= max || nowMs() > _end) return;
    own(c);
    Json *j = entry(c);
    if (j) [list addObject:j];
    [self walk:c depth:depth + 1 max:max into:list];
  }
}

/// Phần tử của tiến trình khác vẽ ở điểm này (trang web trong app); nil khi điểm ấy thuộc về chính app.
- (NSAccessibilityElement *)guest:(CGPoint)p host:(int)pid {
  AXTranslation *t = [_ax objectAtPoint:p displayId:0 bridgeDelegateToken:TOKEN];
  if (!t || t.pid == pid) return nil;
  t.bridgeDelegateToken = TOKEN;
  return [_ax macPlatformElementFromTranslation:t];
}
/// Trang web nằm ở tiến trình riêng và không có trong cây của app: dò theo lưới điểm, mỗi điểm hỏi máy một lần. Chỉ dò
/// khi thật sự có trang web, và bỏ qua chỗ đã biết.
- (BOOL)web:(CGSize)size host:(int)pid max:(NSUInteger)max into:(NSMutableArray *)list {
  if (![_ax respondsToSelector:@selector(objectAtPoint:displayId:bridgeDelegateToken:)]) return NO;
  BOOL any = NO;
  for (int k = 1; k < 4 && !any; k++)
    any = [self guest:CGPointMake(size.width / 2, size.height * k / 4) host:pid] != nil;
  if (!any) return NO;
  NSMutableArray<NSValue *> *known = [NSMutableArray new];
  double end = MIN(_end, nowMs() + 3000);
  static const double AT[4] = {0.12, 0.38, 0.62, 0.88};
  for (double y = 12; y < size.height && nowMs() < end; y += 24) {
    for (int k = 0; k < 4 && list.count < max && nowMs() < end; k++) {
      CGPoint p = {size.width * AT[k], y};
      BOOL seen = NO;
      for (NSValue *r in known) seen = seen || NSPointInRect(p, r.rectValue);
      if (seen) continue;
      NSAccessibilityElement *e = [self guest:p host:pid];
      // Tiện ích báo khung theo gốc riêng của nó: khung không chứa điểm vừa hỏi là khung sai, chạm theo sẽ trượt.
      if (!e || !NSPointInRect(p, NSInsetRect(e.accessibilityFrame, -2, -2))) continue;
      Json *j = entry(e);
      if (!j) continue;
      [known addObject:[NSValue valueWithRect:NSInsetRect(e.accessibilityFrame, -1, -1)]];
      if (![list containsObject:j]) [list addObject:j];
    }
  }
  return YES;
}

/// Màn hình chính tự nhận là app ở trước nhưng hỏi con của nó thì không có trả lời. Điểm trống trên hình nền lại cho
/// đúng nhóm chứa mọi biểu tượng: đi từ nhóm ấy.
- (void)home:(CGSize)size pid:(int)pid max:(NSUInteger)max into:(NSMutableArray *)list {
  if (![_ax respondsToSelector:@selector(objectAtPoint:displayId:bridgeDelegateToken:)]) return;
  NSMutableSet<NSValue *> *walked = [NSMutableSet new];
  static const double AT[5][2] = {{0.5, 0.68}, {0.03, 0.5}, {0.5, 0.92}, {0.25, 0.68}, {0.5, 0.3}};
  for (int k = 0; k < 5 && nowMs() < _end; k++) {
    AXTranslation *t = [_ax objectAtPoint:CGPointMake(size.width * AT[k][0], size.height * AT[k][1]) displayId:0
                      bridgeDelegateToken:TOKEN];
    if (!t || t.pid != pid) continue;
    t.bridgeDelegateToken = TOKEN;
    NSAccessibilityElement *e = [_ax macPlatformElementFromTranslation:t];
    NSValue *frame = [NSValue valueWithRect:e.accessibilityFrame];
    if ([walked containsObject:frame]) continue;
    [walked addObject:frame];
    NSMutableArray *found = [NSMutableArray new];
    Json *j = entry(e);
    if (j) [found addObject:j];
    [self walk:e depth:0 max:max into:found];
    for (Json *f in found) if (list.count < max && ![list containsObject:f]) [list addObject:f];
  }
}

- (Json *)outline:(NSUInteger)max budget:(double)ms screen:(CGSize)screen {
  _end = nowMs() + ms;
  // App đang bận hay vừa đổi thì trả lời trống: hỏi lại một lúc, để model không tưởng màn hình không có gì.
  double patience = nowMs() + MIN(ms, 2500);
  Json *r = [self read:max screen:screen];
  while ((r ? ![r[@"list"] count] && nowMs() < patience : YES) && nowMs() + 250 < _end) {
    usleep(200000);
    r = [self read:max screen:screen] ?: r;
  }
  return r;
}
- (Json *)read:(NSUInteger)max screen:(CGSize)screen {
  int pid = 0;
  NSAccessibilityElement *app = [self front:&pid];
  if (!app) return nil;
  NSMutableArray *list = [NSMutableArray new];
  CGSize size = app.accessibilityFrame.size;
  BOOL bare = size.width <= 0 || size.height <= 0;
  if (bare) size = screen;
  else [self walk:app depth:0 max:max into:list];
  BOOL web = !bare && [self web:size host:pid max:max into:list];
  if (bare) [self home:size pid:pid max:max into:list];
  return @{@"app": text(app.accessibilityLabel), @"pid": @(pid), @"list": list,
           @"size": @[@(size.width), @(size.height)], @"web": @(web),
           @"cut": @(list.count >= max || nowMs() > _end)};
}

/// Phần tử đang nhận phím; NSNull khi app không có phần tử nào như thế, nil khi máy không trả lời.
- (id)holder:(double)budget {
  _end = nowMs() + budget;
  NSAccessibilityElement *app = [self front:NULL];
  if (!app) return nil;
  // Phần tử của cầu nối chỉ trả ô đang nhận phím qua lối hỏi thuộc tính cũ.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  id e = [app accessibilityAttributeValue:NSAccessibilityFocusedUIElementAttribute];
#pragma clang diagnostic pop
  if (![e respondsToSelector:@selector(accessibilityRole)]) return NSNull.null;
  own(e);
  return e;
}
- (Json *)focused {
  id e = [self holder:4000];
  if (!e || e == NSNull.null) return e ? @{} : nil;
  NSString *s = text([e accessibilitySubrole]);
  BOOL secret = [s isEqual:NSAccessibilitySecureTextFieldSubrole];
  return @{@"r": text([e accessibilityRole]), @"s": s, @"l": text([e accessibilityLabel]),
           @"v": secret ? @"" : text([e accessibilityValue])};
}
- (id)typed {
  id e = [self holder:600];
  // Nơi gọi đã thấy có ô đang nhận phím: giờ không thấy nữa là app đang bận nên trả lời trống.
  if (!e || e == NSNull.null) return nil;
  if ([[e accessibilitySubrole] isEqual:NSAccessibilitySecureTextFieldSubrole]) return NSNull.null;
  id v = [e accessibilityValue];
  if ([v isKindOfClass:NSAttributedString.class]) v = [(NSAttributedString *)v string];
  if ([v isKindOfClass:NSString.class]) return v;
  if (v) return NSNull.null;
  // Ô trống, hay app vừa bận giữa hai câu hỏi? App còn chỉ ra được ô thì ô trống thật.
  id again = [self holder:600];
  return again && again != NSNull.null ? @"" : nil;
}
@end
