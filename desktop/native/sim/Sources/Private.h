// Khai báo tối thiểu của CoreSimulator và SimulatorKit để trình biên dịch biết kiểu và quyền sở hữu đối tượng. Không
// liên kết lúc dựng, không kèm tệp nào của Xcode: hai khung này nạp lúc chạy từ chính bản Xcode của người dùng, và
// chỗ nối vào (tìm máy, màn hình, chạm, phím, bảng nhớ tạm, cây nút) kiểm respondsToSelector trước hoặc bắt lỗi ném ra:
// thiếu thì báo cho tiến trình chính để đi đường dự phòng.
#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <IOSurface/IOSurfaceObjC.h>
#import <mach/mach.h>

@interface SimServiceContext : NSObject
+ (instancetype)sharedServiceContextForDeveloperDir:(NSString *)dir error:(NSError **)e;
- (id)defaultDeviceSetWithError:(NSError **)e;
@end

@interface SimDeviceSet : NSObject
- (NSDictionary<NSUUID *, id> *)devicesByUDID;
@end

@interface SimDevice : NSObject
- (NSUInteger)state;
- (id)io;
- (NSUInteger)registerNotificationHandlerOnQueue:(dispatch_queue_t)q handler:(void (^)(NSDictionary *))h;
- (mach_port_t)lookup:(NSString *)service error:(NSError **)e;
- (BOOL)postDarwinNotification:(NSString *)name error:(NSError **)e;
- (BOOL)setHardwareKeyboardEnabled:(BOOL)on keyboardType:(uint8_t)t error:(NSError **)e;
- (void)sendAccessibilityRequestAsync:(id)r completionQueue:(dispatch_queue_t)q completionHandler:(void (^)(id))h;
@end

@protocol SimPort <NSObject>
- (NSArray *)ioPorts;
- (id)descriptor;
@end

@protocol SimScreenProps <NSObject>
- (uint32_t)screenID;
- (NSUInteger)screenType;
- (uint32_t)uiOrientation;
- (int)powerState;
@end

@protocol SimScreen <NSObject>
@optional
- (IOSurface *)framebufferSurface;
- (id<SimScreenProps>)screenProperties;
// Xcode mới: một lần đăng ký cho khung hình, đổi bề mặt và đổi hướng.
- (void)registerScreenCallbacksWithUUID:(NSUUID *)u callbackQueue:(dispatch_queue_t)q frameCallback:(void (^)(void))f
                surfacesChangedCallback:(void (^)(IOSurface *, IOSurface *))s
              propertiesChangedCallback:(void (^)(id<SimScreenProps>))p;
- (void)unregisterScreenCallbacksWithUUID:(NSUUID *)u;
// Xcode cũ hơn: vùng vừa vẽ và bề mặt đăng ký riêng.
- (void)registerCallbackWithUUID:(NSUUID *)u damageRectanglesCallback:(void (^)(NSArray *))f;
- (void)unregisterDamageRectanglesCallbackWithUUID:(NSUUID *)u;
- (void)registerCallbackWithUUID:(NSUUID *)u ioSurfacesChangeCallback:(void (^)(IOSurface *, IOSurface *))s;
- (void)unregisterIOSurfacesChangeCallbackWithUUID:(NSUUID *)u;
@end

@interface SimHID : NSObject
- (instancetype)initWithDevice:(id)d error:(NSError **)e;
- (void)sendWithMessage:(void *)m freeWhenDone:(BOOL)f completionQueue:(dispatch_queue_t)q
             completion:(void (^)(NSError *))c;
@end

@interface SimPasteboard : NSObject
- (instancetype)initWithConnectingToPort:(mach_port_t)p managingPasteboard:(id)b delegate:(id)d
                           delegateQueue:(dispatch_queue_t)q;
- (void)push;
- (void)pull;
+ (NSString *)machServiceName;
@end

@interface AXTranslation : NSObject
- (void)setBridgeDelegateToken:(NSString *)t;
- (int)pid;
@end

@interface AXTranslator : NSObject
+ (instancetype)sharedInstance;
+ (id)emptyResponse;
- (void)setBridgeTokenDelegate:(id)d;
- (void)setSupportsDelegateTokens:(BOOL)on;
- (void)setAccessibilityEnabled:(BOOL)on;
- (AXTranslation *)frontmostApplicationWithDisplayId:(uint32_t)d bridgeDelegateToken:(NSString *)t;
- (AXTranslation *)objectAtPoint:(CGPoint)p displayId:(uint32_t)d bridgeDelegateToken:(NSString *)t;
- (id)macPlatformElementFromTranslation:(AXTranslation *)t;
@end

// Hàm C của SimulatorKit dựng một thông điệp chạm / phím (calloc, bên nhận giải phóng).
typedef void *(*TouchMessage)(CGPoint *a, CGPoint *b, uint32_t target, NSUInteger type, NSUInteger edge, CGSize size);
typedef void *(*KeyMessage)(uint32_t usage, uint32_t direction);
typedef void *(*ButtonMessage)(uint32_t button, uint32_t direction, uint32_t target);
typedef void *(*UsageMessage)(uint32_t target, uint32_t page, uint32_t usage, uint32_t direction);
