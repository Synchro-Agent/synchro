#import <Foundation/Foundation.h>

typedef NSDictionary<NSString *, id> Json;

/// Đồng hồ chung của mọi mốc giờ gửi ra: mili giây từ lúc máy Mac bật, không tính lúc ngủ.
double nowMs(void);
/// Sự kiện: {"ev": tên, …}
void emitEvent(NSString *name, Json *body);
/// Trả lời yêu cầu: {"id": id, …} hoặc {"id": id, "error": mã, "message": chữ}
void reply(id rid, Json *body);
void replyError(id rid, NSString *code, NSString *message);
/// Ảnh chụp trả theo mã yêu cầu.
void replyBytes(uint32_t rid, NSData *bytes);

typedef struct {
  BOOL key;
  uint8_t codec;  // 0: H.264 Annex B, 1: JPEG
  uint16_t turn;  // độ, chiều kim đồng hồ
  uint32_t seq;
  double at;
  uint32_t w, h;
} FrameHead;
void emitFrame(FrameHead head, NSData *bytes);
