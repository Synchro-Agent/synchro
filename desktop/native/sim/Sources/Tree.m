// Đọc cây giao diện qua cầu trợ năng có sẵn của macOS (thứ Accessibility Inspector dùng cho máy giả lập). Mỗi thuộc
// tính là một lượt hỏi sang máy nên chỉ hỏi những gì model cần, có giới hạn số phần tử và thời gian: app đang bận thì trả
// phần đã đọc được chứ không treo.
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

- (void)walk:(NSAccessibilityElement *)el depth:(int)depth max:(NSUInteger)max into:(NSMutableArray *)list {
  if (depth > 40) return;
  for (id c in el.accessibilityChildren) {
    if (list.count >= max || nowMs() > _end) return;
    own(c);
    NSAccessibilityElement *e = c;
    NSRect f = e.accessibilityFrame;
    NSString *l = text(e.accessibilityLabel), *i = text(e.accessibilityIdentifier), *role = text(e.accessibilityRole);
    NSString *s = text(e.accessibilitySubrole);
    // Ô mật khẩu: không đọc giá trị, kể cả dấu chấm (lộ độ dài).
    BOOL secret = [s isEqual:NSAccessibilitySecureTextFieldSubrole];
    NSString *v = secret ? @"" : text(e.accessibilityValue);
    if ((l.length || i.length || v.length) && f.size.width > 0 && f.size.height > 0)
      [list addObject:@{@"r": role, @"s": s, @"l": l, @"v": v, @"i": i, @"on": @(e.isAccessibilityEnabled),
        @"f": @[@(round(f.origin.x)), @(round(f.origin.y)), @(round(f.size.width)), @(round(f.size.height))]}];
    [self walk:e depth:depth + 1 max:max into:list];
  }
}

- (Json *)outline:(NSUInteger)max budget:(double)ms {
  _end = nowMs() + ms;
  int pid = 0;
  NSAccessibilityElement *app = [self front:&pid];
  // App đang mở hay vừa đổi: máy chưa biết ai ở trước, hỏi lại tới hết thời gian cho phép.
  while (!app && nowMs() + 250 < _end) {
    usleep(200000);
    app = [self front:&pid];
  }
  if (!app) return nil;
  NSMutableArray *list = [NSMutableArray new];
  NSRect f = app.accessibilityFrame;
  [self walk:app depth:0 max:max into:list];
  return @{@"app": text(app.accessibilityLabel), @"pid": @(pid), @"list": list,
           @"size": @[@(f.size.width), @(f.size.height)], @"cut": @(list.count >= max || nowMs() > _end)};
}

- (Json *)focused {
  _end = nowMs() + 4000;
  NSAccessibilityElement *app = [self front:NULL];
  if (!app) return nil;
  // Phần tử của cầu nối chỉ trả ô đang nhận phím qua lối hỏi thuộc tính cũ.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  id e = [app accessibilityAttributeValue:NSAccessibilityFocusedUIElementAttribute];
#pragma clang diagnostic pop
  if (![e respondsToSelector:@selector(accessibilityRole)]) return @{};
  own(e);
  NSString *s = text([e accessibilitySubrole]);
  BOOL secret = [s isEqual:NSAccessibilitySecureTextFieldSubrole];
  return @{@"r": text([e accessibilityRole]), @"s": s, @"l": text([e accessibilityLabel]),
           @"v": secret ? @"" : text([e accessibilityValue])};
}
@end
