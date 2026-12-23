#import "Private.h"
#import "Wire.h"

/// Chạm, cuộn, phím, chữ, nút cứng, xoay của một máy. Tọa độ là phần của màn hình gốc (cầm dọc), 0…1 mỗi chiều. Mọi
/// việc chạy trên hàng đợi q; cử chỉ có giờ giấc chạy bằng hẹn giờ nên không chặn lệnh dừng.
@interface Input : NSObject
@property(readonly) dispatch_queue_t q;
/// Chạm được qua SimulatorKit; NO thì tiến trình chính đi đường dự phòng.
@property(readonly) BOOL touches;
@property(readonly) BOOL keys;
@property(readonly) BOOL pasteboard;
/// Màn hình nhận chạm.
@property uint32_t screenID;
- (instancetype)initWithDevice:(SimDevice *)d;
- (NSString *)touch:(NSString *)phase points:(NSArray *)p edge:(NSUInteger)edge;
/// Cử chỉ soạn sẵn: [[ms, x, y] hoặc [ms, x, y, x2, y2], …]; mỗi điểm được báo ra để khung vẽ chấm chạm theo.
- (void)gesture:(NSArray *)steps edge:(NSUInteger)edge done:(void (^)(NSString *error))done;
/// Cuộn bằng bàn di: một ngón ảo đặt ở chỗ con trỏ, kéo theo, tự nhấc khi ngừng cuộn.
- (void)scroll:(CGPoint)at by:(CGPoint)d;
- (NSString *)key:(uint32_t)usage down:(BOOL)down;
- (void)text:(NSString *)s paste:(BOOL)paste erase:(NSUInteger)erase done:(void (^)(NSString *error))done;
- (NSString *)button:(uint32_t)page usage:(uint32_t)usage down:(BOOL)down;
- (NSString *)rotate:(uint32_t)orientation;
/// Dừng cử chỉ đang chạy và nhấc mọi ngón, mọi phím còn giữ.
- (void)cancel;
@end
