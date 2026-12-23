// Đầu ra của synchro-sim trên stdout: từng gói [độ dài u32 BE][loại u8][nội dung]. Loại 1 là JSON, 2 là khung hình (đầu
// 28 byte rồi tới dữ liệu nén), 3 là ảnh chụp ([mã yêu cầu u32 BE][ảnh]). Đầu vào là JSON từng dòng trên stdin. Không mở
// cổng mạng nào: chỉ tiến trình đã tạo ra nó đọc được màn hình và gửi được chạm.
#import "Wire.h"
#import <sys/uio.h>
#import <unistd.h>

static NSLock *gate(void) {
  static NSLock *l;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ l = [NSLock new]; });
  return l;
}

double nowMs(void) { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6; }

static void put(uint8_t kind, const void *head, size_t headLen, NSData *body) {
  uint8_t top[5];
  OSWriteBigInt32(top, 0, (uint32_t)(1 + headLen + body.length));
  top[4] = kind;
  struct iovec v[3] = {{top, 5}, {(void *)head, headLen}, {(void *)body.bytes, body.length}};
  NSLock *l = gate();
  [l lock];
  int i = 0;
  while (i < 3) {
    if (!v[i].iov_len) { i++; continue; }
    ssize_t n = writev(STDOUT_FILENO, v + i, 3 - i);
    if (n < 0) {
      if (errno == EINTR) continue;
      // Đầu đọc đã đóng: Synchro không còn, tiến trình này cũng hết việc.
      _exit(0);
    }
    while (i < 3 && (size_t)n >= v[i].iov_len) n -= v[i++].iov_len;
    if (i < 3) {
      v[i].iov_base = (char *)v[i].iov_base + n;
      v[i].iov_len -= (size_t)n;
    }
  }
  [l unlock];
}

static void putJson(NSDictionary *d) {
  NSError *e = nil;
  NSData *b = [NSJSONSerialization isValidJSONObject:d] ? [NSJSONSerialization dataWithJSONObject:d options:0 error:&e]
                                                        : nil;
  // Không mã hóa được thì vẫn phải trả lời, để bên gọi không chờ tới hết hạn.
  if (!b) {
    NSDictionary *bad = @{@"id": d[@"id"] ?: @0, @"error": @"json", @"message": e.localizedDescription ?: @""};
    b = [NSJSONSerialization dataWithJSONObject:bad options:0 error:nil];
  }
  put(1, NULL, 0, b);
}

void emitEvent(NSString *name, Json *body) {
  NSMutableDictionary *d = [NSMutableDictionary dictionaryWithDictionary:body ?: @{}];
  d[@"ev"] = name;
  putJson(d);
}
void reply(id rid, Json *body) {
  if (!rid) return;
  NSMutableDictionary *d = [NSMutableDictionary dictionaryWithDictionary:body ?: @{}];
  d[@"id"] = rid;
  putJson(d);
}
void replyError(id rid, NSString *code, NSString *message) {
  reply(rid, @{@"error": code, @"message": message ?: @""});
}
void replyBytes(uint32_t rid, NSData *bytes) {
  uint8_t h[4];
  OSWriteBigInt32(h, 0, rid);
  put(3, h, 4, bytes);
}
void emitFrame(FrameHead f, NSData *bytes) {
  uint8_t h[28];
  h[0] = f.key ? 1 : 0;
  h[1] = f.codec;
  OSWriteBigInt16(h, 2, f.turn);
  OSWriteBigInt32(h, 4, f.seq);
  union { double d; uint64_t u; } at = {.d = f.at};
  OSWriteBigInt64(h, 8, at.u);
  OSWriteBigInt32(h, 16, f.w);
  OSWriteBigInt32(h, 20, f.h);
  OSWriteBigInt32(h, 24, 0);
  put(2, h, 28, bytes);
}
