#import "Private.h"
#import "Wire.h"

/// Cây trợ năng của app đang ở trước trên máy, đọc từ phía máy Mac: không cần cài hay chạy gì trên máy giả lập.
@interface Tree : NSObject
@property(readonly) dispatch_queue_t q;
@property(readonly) BOOL ready;
- (instancetype)initWithDevice:(SimDevice *)d;
/// {app, pid, list:[{r, s, l, v, i, on, f:[x,y,w,h]}], cut}; nil: app chưa trả lời.
- (Json *)outline:(NSUInteger)max budget:(double)ms;
/// {r, s, l, v} của ô đang nhận phím; {} khi không có.
- (Json *)focused;
@end
