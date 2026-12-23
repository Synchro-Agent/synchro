#import "Wire.h"
#import <CoreVideo/CoreVideo.h>

/// Nén từng khung của bề mặt màn hình thành H.264 bằng phần cứng (không có thì JPEG). Gọi trên một hàng đợi duy nhất.
@interface Encoder : NSObject
/// Gọi khi một khung nén xong, trên luồng của bộ nén. data nil: khung hỏng.
@property(copy) void (^onFrame)(FrameHead head, NSData *data);
@property(readonly) uint8_t codec;
/// Cạnh dài tối đa của hình gửi ra, điểm ảnh; 0 là đúng cỡ gốc.
@property(nonatomic) uint32_t maxSide;
- (BOOL)encode:(CVPixelBufferRef)src turn:(uint16_t)turn seq:(uint32_t)seq key:(BOOL)key;
- (void)close;
@end

/// Ảnh tĩnh của bề mặt: thu về w×h (cỡ sau khi xoay), xoay turn độ theo chiều kim đồng hồ.
NSData *stillImage(CVPixelBufferRef src, uint16_t turn, size_t w, size_t h, BOOL png, double quality);
