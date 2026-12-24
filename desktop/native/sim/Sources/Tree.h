#import "Private.h"
#import "Wire.h"

/// Cây trợ năng của app đang ở trước trên máy, đọc từ phía máy Mac: không cần cài hay chạy gì trên máy giả lập.
@interface Tree : NSObject
@property(readonly) dispatch_queue_t q;
@property(readonly) BOOL ready;
- (instancetype)initWithDevice:(SimDevice *)d;
/// {app, pid, list:[{r, s, l, v, i, on, f:[x,y,w,h]}], cut}; nil: app chưa trả lời.
/// screen: cỡ màn hình theo điểm, cho màn hình chính (nó không tự cho biết cỡ).
- (Json *)outline:(NSUInteger)max budget:(double)ms screen:(CGSize)screen;
/// {r, s, l, v} của ô đang nhận phím; {} khi không có.
- (Json *)focused;
/// Toàn bộ chữ trong ô đang nhận phím; NSNull: ô mật khẩu hay ô không cho đọc; nil: app chưa trả lời.
- (id)typed;
@end
