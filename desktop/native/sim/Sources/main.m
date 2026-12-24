// synchro-sim: tiến trình con của Synchro Desktop, mỗi máy giả lập một tiến trình. Đọc màn hình đang chạy và đưa chạm,
// phím vào máy mà không cần mở cửa sổ máy giả lập, bằng chính CoreSimulator và SimulatorKit trong bản Xcode của người
// dùng (nạp lúc chạy). Tách riêng khỏi synchro-helper: Xcode đổi nội tình làm hỏng phần này thì chỉ khung máy giả lập
// chuyển sang đường dự phòng.
//   synchro-sim --developer-dir <…/Contents/Developer> --udid <UDID>
// Thoát khi stdin đóng, nên Synchro bị tắt ngang cũng không để lại tiến trình nào.
#import "Input.h"
#import "Screen.h"
#import "Tree.h"
#import <dlfcn.h>

static const int API = 1;
enum { SHUTDOWN = 1, BOOTED = 3 };

static SimDevice *device;
static Screen *screen;
static Input *input;
static Tree *tree;
static NSString *dev;
static dispatch_queue_t life;

static _Noreturn void die(NSString *code, NSString *message) {
  emitEvent(@"fatal", @{@"code": code, @"message": message ?: @""});
  exit(3);
}

/// Khung riêng của Xcode ném lỗi khi kiểu dữ liệu đã đổi: báo rõ để tiến trình chính đi đường dự phòng, không sập.
static void guarded(NSString *what, void (^f)(void)) {
  @try {
    f();
  } @catch (NSException *e) {
    die(@"no_api", [NSString stringWithFormat:@"%@: %@", what, e.reason]);
  }
}

static BOOL load(NSArray<NSString *> *paths) {
  for (NSString *p in paths)
    if (dlopen(p.fileSystemRepresentation, RTLD_NOW | RTLD_GLOBAL)) return YES;
  return NO;
}

static SimDevice *findDevice(NSString *udid) {
  NSString *core = @"Library/PrivateFrameworks/CoreSimulator.framework/CoreSimulator";
  if (!load(@[@"/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator",
              [dev stringByAppendingPathComponent:core]]))
    die(@"no_framework", @(dlerror() ?: ""));
  // Xcode 27 để SimulatorKit trong SharedFrameworks, các bản trước để trong Developer.
  if (!load(@[[dev stringByAppendingPathComponent:@"../SharedFrameworks/SimulatorKit.framework/SimulatorKit"],
              [dev stringByAppendingPathComponent:@"Library/PrivateFrameworks/SimulatorKit.framework/SimulatorKit"]]))
    emitEvent(@"note", @{@"what": @"kit", @"message": @(dlerror() ?: "")});
  Class c = NSClassFromString(@"SimServiceContext");
  if (![c respondsToSelector:@selector(sharedServiceContextForDeveloperDir:error:)]
      || ![c instancesRespondToSelector:@selector(defaultDeviceSetWithError:)]) die(@"no_api", @"SimServiceContext");
  NSError *e = nil;
  SimServiceContext *ctx = [(Class)c sharedServiceContextForDeveloperDir:dev error:&e];
  SimDeviceSet *set = [ctx defaultDeviceSetWithError:&e];
  if (!set) die(@"no_service", e.localizedDescription);
  NSUUID *u = [[NSUUID alloc] initWithUUIDString:udid];
  SimDevice *d = u ? set.devicesByUDID[u] : nil;
  if (!d) die(@"no_device", udid);
  if (![d respondsToSelector:@selector(io)] || ![d respondsToSelector:@selector(state)]) die(@"no_api", @"SimDevice");
  return d;
}

/// Máy vừa bật: màn hình có sau trạng thái "đã bật" một lúc nên thử lại vài lần.
static void start(int tries) {
  if (screen || device.state != BOOTED) return;
  Screen *s = [[Screen alloc] initWithDevice:device];
  __block BOOL ok = NO;
  __block Json *info = nil;
  dispatch_sync(s.q, ^{
    guarded(@"Screen", ^{
      ok = [s attach];
      if (ok) info = s.info;
    });
  });
  if (!ok) {
    if (tries <= 0) die(@"no_screen", @"");
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 300 * NSEC_PER_MSEC), life, ^{ start(tries - 1); });
    return;
  }
  screen = s;
  guarded(@"Input", ^{
    input = [[Input alloc] initWithDevice:device];
    input.screenID = s.screenID;
    tree = [[Tree alloc] initWithDevice:device];
    Tree *t = tree;
    if (t.ready) input.typed = ^{
      __block NSString *v = nil;
      dispatch_sync(t.q, ^{ v = [t typed]; });
      return v;
    };
  });
  emitEvent(@"ready", @{@"api": @(API), @"screen": info, @"touch": @(input.touches), @"keys": @(input.keys),
    @"paste": @(input.pasteboard), @"tree": @(tree.ready), @"pid": @(getpid()), @"at": @(nowMs())});
}

static void stopAll(NSString *why) {
  if (!screen) return;
  Screen *s = screen;
  screen = nil;
  input = nil;
  tree = nil;
  dispatch_sync(s.q, ^{ [s detach]; });
  emitEvent(@"gone", @{@"why": why});
}

static void watch(void) {
  if (![device respondsToSelector:@selector(registerNotificationHandlerOnQueue:handler:)]) return;
  [device registerNotificationHandlerOnQueue:life handler:^(__unused NSDictionary *n) {
    NSUInteger st = device.state;
    if (st == BOOTED) return start(100);
    stopAll(st == SHUTDOWN ? @"shutdown" : @"busy");
  }];
}

static double num(Json *j, NSString *k, double other) {
  id v = j[k];
  return [v isKindOfClass:NSNumber.class] && isfinite([v doubleValue]) ? [v doubleValue] : other;
}
static NSString *str(Json *j, NSString *k) { return [j[k] isKindOfClass:NSString.class] ? j[k] : nil; }
static NSArray *arr(Json *j, NSString *k) { return [j[k] isKindOfClass:NSArray.class] ? j[k] : nil; }
static void answer(id rid, NSString *error) {
  if (error) replyError(rid, error, @"");
  else reply(rid, nil);
}

static void run(Json *j) {
  NSString *op = str(j, @"op");
  id rid = [j[@"id"] isKindOfClass:NSNumber.class] ? j[@"id"] : nil;
  if ([op isEqual:@"ping"]) return reply(rid, @{@"at": @(nowMs()), @"pid": @(getpid())});
  Screen *s = screen;
  Input *in = input;
  Tree *t = tree;
  if (!s) return replyError(rid, @"off", @"");

  if ([op isEqual:@"view"]) {
    dispatch_async(s.q, ^{
      [s view:[j[@"on"] boolValue] max:(uint32_t)MAX(0, num(j, @"max", 0)) fps:num(j, @"fps", 60)];
      reply(rid, nil);
    });
  } else if ([op isEqual:@"ack"]) {
    dispatch_async(s.q, ^{ [s ack:(uint32_t)num(j, @"seq", 0)]; });
  } else if ([op isEqual:@"key_frame"]) {
    dispatch_async(s.q, ^{ [s requestKey]; });
  } else if ([op isEqual:@"touch"]) {
    dispatch_async(in.q, ^{ answer(rid, [in touch:str(j, @"phase") points:arr(j, @"p")]); });
    dispatch_async(s.q, ^{ [s handsOn]; });
  } else if ([op isEqual:@"gesture"]) {
    dispatch_async(in.q, ^{
      [in gesture:arr(j, @"steps") done:^(NSString *e) { answer(rid, e); }];
    });
  } else if ([op isEqual:@"scroll"]) {
    CGPoint at = CGPointMake(num(j, @"x", -1), num(j, @"y", -1)), by = CGPointMake(num(j, @"dx", 0), num(j, @"dy", 0));
    dispatch_async(in.q, ^{ [in scroll:at by:by]; });
    dispatch_async(s.q, ^{ [s handsOn]; });
  } else if ([op isEqual:@"cancel"]) {
    dispatch_async(in.q, ^{
      [in cancel];
      reply(rid, nil);
    });
  } else if ([op isEqual:@"key"]) {
    dispatch_async(s.q, ^{ [s handsOn]; });
    dispatch_async(in.q, ^{ answer(rid, [in key:(uint32_t)num(j, @"usage", 0) down:[j[@"down"] boolValue]]); });
  } else if ([op isEqual:@"text"]) {
    NSString *text = str(j, @"text") ?: @"";
    dispatch_async(in.q, ^{
      [in text:text paste:[j[@"paste"] boolValue] erase:(NSUInteger)MAX(0, num(j, @"erase", 0))
          done:^(NSString *e) { answer(rid, e); }];
    });
  } else if ([op isEqual:@"button"]) {
    uint32_t page = (uint32_t)num(j, @"page", 0), usage = (uint32_t)num(j, @"usage", 0);
    double hold = num(j, @"ms", -1);
    dispatch_async(in.q, ^{
      // Có thời gian giữ: một lần bấm trọn vẹn. Không có: nhấn hoặc nhả theo tay người dùng.
      NSString *e = [in button:page usage:usage down:hold >= 0 || [j[@"down"] boolValue]];
      if (e || hold < 0) return answer(rid, e);
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(MIN(MAX(hold, 40), 5000) * 1e6)), in.q, ^{
        answer(rid, [in button:page usage:usage down:NO]);
      });
    });
  } else if ([op isEqual:@"rotate"]) {
    uint32_t to = (uint32_t)num(j, @"to", 0);
    dispatch_async(in.q, ^{
      NSString *e = [in rotate:to];
      // Thân máy xoay ngay theo tay; app chỉ chạy dọc thì hình bên trong vẫn nằm như trên máy thật.
      static const uint16_t TURN[5] = {0, 0, 180, 270, 90};
      if (!e) dispatch_async(s.q, ^{ s.turn = TURN[to]; });
      answer(rid, e);
    });
  } else if ([op isEqual:@"shake"]) {
    NSError *e = nil;
    BOOL ok = [device respondsToSelector:@selector(postDarwinNotification:error:)]
      && [device postDarwinNotification:@"com.apple.UIKit.SimulatorShake" error:&e];
    answer(rid, ok ? nil : @"no_shake");
  } else if ([op isEqual:@"keyboard"]) {
    NSError *e = nil;
    BOOL ok = [device respondsToSelector:@selector(setHardwareKeyboardEnabled:keyboardType:error:)]
      && [device setHardwareKeyboardEnabled:![j[@"soft"] boolValue] keyboardType:0 error:&e];
    if (ok) reply(rid, nil);
    else replyError(rid, @"no_keyboard", e.localizedDescription);
  } else if ([op isEqual:@"shot"]) {
    dispatch_async(s.q, ^{
      NSData *b = [s still:(size_t)MAX(0, num(j, @"max", 0)) points:CGSizeMake(num(j, @"w", 0), num(j, @"h", 0))
                       png:[j[@"png"] boolValue]];
      if (b) replyBytes([rid unsignedIntValue], b);
      else replyError(rid, @"no_picture", @"");
    });
  } else if ([op isEqual:@"settle"]) {
    dispatch_async(s.q, ^{
      [s settle:num(j, @"quiet", 300) timeout:num(j, @"timeout", 4000) done:^(BOOL calm, double ms) {
        reply(rid, @{@"calm": @(calm), @"ms": @(round(ms))});
      }];
    });
  } else if ([op isEqual:@"tree"] || [op isEqual:@"focus"]) {
    BOOL whole = [op isEqual:@"tree"];
    if (!t.ready) return replyError(rid, @"no_tree", @"");
    dispatch_async(t.q, ^{
      Json *r = whole ? [t outline:(NSUInteger)num(j, @"max", 400) budget:num(j, @"budget", 6000)
                                 screen:CGSizeMake(num(j, @"w", 0), num(j, @"h", 0))] : [t focused];
      if (r) reply(rid, r);
      else replyError(rid, @"no_answer", @"");
    });
  } else {
    replyError(rid, @"bad_op", op);
  }
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    signal(SIGPIPE, SIG_IGN);
    NSString *udid = nil;
    for (int i = 1; i + 1 < argc; i += 2) {
      if (!strcmp(argv[i], "--developer-dir")) dev = @(argv[i + 1]);
      if (!strcmp(argv[i], "--udid")) udid = @(argv[i + 1]);
    }
    if (!dev || !udid) die(@"bad_args", @"");
    life = dispatch_queue_create("synchro.sim.life", DISPATCH_QUEUE_SERIAL);
    [NSThread detachNewThreadWithBlock:^{
      char *line = NULL;
      size_t cap = 0;
      ssize_t n;
      while ((n = getline(&line, &cap, stdin)) > 0) {
        @autoreleasepool {
          NSData *b = [NSData dataWithBytes:line length:(NSUInteger)n];
          Json *j = [NSJSONSerialization JSONObjectWithData:b options:0 error:nil];
          // Không chờ: lúc nối vào máy bị kẹt thì luồng này vẫn phải thấy được stdin đóng.
          if ([j isKindOfClass:NSDictionary.class]) dispatch_async(life, ^{ run(j); });
          else emitEvent(@"note", @{@"what": @"bad_line"});
        }
      }
      // Synchro đã đóng hay bị tắt ngang: nhấc ngón còn đang chạm rồi thoát.
      dispatch_async(life, ^{
        Input *in = input;
        if (in) dispatch_sync(in.q, ^{ [in cancel]; });
        usleep(20000);
        _exit(0);
      });
      // Phần nào đó của máy giả lập không trả lời: vẫn phải thoát.
      usleep(500000);
      _exit(0);
    }];
    dispatch_async(life, ^{
      device = findDevice(udid);
      watch();
      if (device.state == BOOTED) start(100);
      else emitEvent(@"gone", @{@"why": @"off"});
    });
    dispatch_main();
  }
}
