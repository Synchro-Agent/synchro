#import "Encoder.h"
#import "Private.h"

/// Màn hình chính của một máy đang bật: khung hình theo từng lần vẽ, hướng giao diện, ảnh tĩnh, chờ màn hình lặng.
/// Mọi việc chạy trên hàng đợi q.
@interface Screen : NSObject
@property(readonly) dispatch_queue_t q;
/// "screen": báo từng khung; "damage": báo vùng vẽ (Xcode cũ); "poll": tự xem bề mặt có đổi không.
@property(readonly) NSString *source;
@property(readonly) uint32_t screenID;
/// Hướng đang giữ máy (góc xoay hình, độ theo chiều kim đồng hồ).
@property(nonatomic) uint16_t turn;
- (instancetype)initWithDevice:(SimDevice *)d;
/// NO: máy vừa bật, màn hình chưa có, thử lại sau.
- (BOOL)attach;
- (void)detach;
- (Json *)info;
- (void)view:(BOOL)on max:(uint32_t)max fps:(double)fps;
- (void)requestKey;
- (void)ack:(uint32_t)seq;
/// Người dùng hay model vừa chạm: trong một giây tới, khung nào bị lỡ thì tự bù.
- (void)handsOn;
- (NSData *)still:(size_t)max points:(CGSize)points png:(BOOL)png;
- (void)settle:(double)quiet timeout:(double)timeout done:(void (^)(BOOL calm, double ms))done;
@end
