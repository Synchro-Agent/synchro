// Khung hình của máy giả lập là một IOSurface BGRA dùng lại liên tục: chép (và thu nhỏ) sang ảnh NV12 của riêng mình
// trước rồi mới nén, để khung sau vẽ đè không làm rách khung đang nén. Chất lượng giữ đều thay vì giữ băng thông: hình
// chỉ đi trong máy nên chữ luôn nét, màn hình đứng yên thì không gửi gì.
#import "Encoder.h"
#import "Sps.h"
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <VideoToolbox/VideoToolbox.h>

// Phiên nén không mở được thường là tạm thời (máy vừa thức, bộ nén đang bận): đi ảnh JPEG một lúc rồi thử lại.
static const double RETRY_MS = 5000;
static const uint8_t START[4] = {0, 0, 0, 1};

/// Mẫu AVCC (độ dài đứng trước) → Annex B (mã bắt đầu đứng trước). Khung khóa kèm SPS, PPS để vào giữa chừng cũng
/// xem được.
static NSData *annexB(CMSampleBufferRef sb, BOOL key) {
  CMBlockBufferRef block = CMSampleBufferGetDataBuffer(sb);
  if (!block) return nil;
  NSMutableData *out = [NSMutableData dataWithCapacity:CMBlockBufferGetDataLength(block) + 128];
  if (key) {
    CMFormatDescriptionRef f = CMSampleBufferGetFormatDescription(sb);
    size_t count = 0;
    CMVideoFormatDescriptionGetH264ParameterSetAtIndex(f, 0, NULL, NULL, &count, NULL);
    for (size_t i = 0; i < count; i++) {
      const uint8_t *p = NULL;
      size_t n = 0;
      if (CMVideoFormatDescriptionGetH264ParameterSetAtIndex(f, i, &p, &n, NULL, NULL) != noErr) return nil;
      [out appendBytes:START length:4];
      if (n && (p[0] & 31) == 7) [out appendData:inOrderSps(p, n)];
      else [out appendBytes:p length:n];
    }
  }
  size_t from = out.length, n = CMBlockBufferGetDataLength(block);
  [out increaseLengthBy:n];
  uint8_t *b = (uint8_t *)out.mutableBytes + from;
  if (CMBlockBufferCopyDataBytes(block, 0, n, b) != kCMBlockBufferNoErr) return nil;
  for (size_t at = 0; at + 4 <= n;) {
    uint32_t len = OSReadBigInt32(b, at);
    memcpy(b + at, START, 4);
    at += 4 + (size_t)len;
  }
  return out;
}

@implementation Encoder {
  VTCompressionSessionRef _vt;
  VTPixelTransferSessionRef _copy;
  CVPixelBufferPoolRef _pool;
  size_t _w, _h;
  double _retry;
}

- (instancetype)init {
  if ((self = [super init])) VTPixelTransferSessionCreate(NULL, &_copy);
  return self;
}
- (void)dealloc {
  [self close];
  if (_copy) CFRelease(_copy);
}
- (void)close {
  if (_vt) {
    VTCompressionSessionCompleteFrames(_vt, kCMTimeInvalid);
    VTCompressionSessionInvalidate(_vt);
    CFRelease(_vt);
  }
  if (_pool) CVPixelBufferPoolRelease(_pool);
  _vt = NULL;
  _pool = NULL;
  _w = _h = 0;
}

- (BOOL)open:(size_t)w height:(size_t)h {
  [self close];
  NSDictionary *spec = @{(id)kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder: @YES};
  OSStatus st = VTCompressionSessionCreate(NULL, (int32_t)w, (int32_t)h, kCMVideoCodecType_H264,
                                           (__bridge CFDictionaryRef)spec, NULL, NULL, NULL, NULL, &_vt);
  if (st == noErr) {
    NSDictionary *set = @{
      (id)kVTCompressionPropertyKey_RealTime: @YES,
      (id)kVTCompressionPropertyKey_AllowFrameReordering: @NO,
      (id)kVTCompressionPropertyKey_ProfileLevel: (id)kVTProfileLevel_H264_High_AutoLevel,
      (id)kVTCompressionPropertyKey_ExpectedFrameRate: @60,
      // Khung khóa chỉ khi có đầu xem mới hay đầu xem cần làm lại: đều đặn thì chỉ tốn chỗ.
      (id)kVTCompressionPropertyKey_MaxKeyFrameInterval: @1000000,
      (id)kVTCompressionPropertyKey_ColorPrimaries: (id)kCVImageBufferColorPrimaries_ITU_R_709_2,
      (id)kVTCompressionPropertyKey_TransferFunction: (id)kCVImageBufferTransferFunction_sRGB,
      (id)kVTCompressionPropertyKey_YCbCrMatrix: (id)kCVImageBufferYCbCrMatrix_ITU_R_709_2,
    };
    VTSessionSetProperties(_vt, (__bridge CFDictionaryRef)set);
    // Bộ nén của máy Intel không nhận mức chất lượng: đặt băng thông rộng.
    if (VTSessionSetProperty(_vt, kVTCompressionPropertyKey_Quality, (__bridge CFTypeRef)@0.85) != noErr)
      VTSessionSetProperty(_vt, kVTCompressionPropertyKey_AverageBitRate, (__bridge CFTypeRef)@30000000);
    st = VTCompressionSessionPrepareToEncodeFrames(_vt);
  }
  if (st != noErr) {
    if (_vt) CFRelease(_vt);
    _vt = NULL;
    emitEvent(@"note", @{@"what": @"encoder", @"code": @(st)});
  }
  _codec = _vt ? 0 : 1;
  _retry = _vt ? INFINITY : nowMs() + RETRY_MS;
  NSDictionary *px = @{
    (id)kCVPixelBufferPixelFormatTypeKey: @(_vt ? kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
                                                : kCVPixelFormatType_32BGRA),
    (id)kCVPixelBufferWidthKey: @(w), (id)kCVPixelBufferHeightKey: @(h),
    (id)kCVPixelBufferIOSurfacePropertiesKey: @{},
  };
  if (CVPixelBufferPoolCreate(NULL, NULL, (__bridge CFDictionaryRef)px, &_pool) != kCVReturnSuccess) return NO;
  _w = w;
  _h = h;
  return YES;
}

- (BOOL)encode:(CVPixelBufferRef)src turn:(uint16_t)turn seq:(uint32_t)seq key:(BOOL)key {
  size_t sw = CVPixelBufferGetWidth(src), sh = CVPixelBufferGetHeight(src);
  double k = self.maxSide ? MIN(1.0, (double)self.maxSide / (double)MAX(sw, sh)) : 1;
  // H.264 cần cạnh chẵn.
  size_t w = MAX((size_t)2, (size_t)lround(sw * k) & ~(size_t)1);
  size_t h = MAX((size_t)2, (size_t)lround(sh * k) & ~(size_t)1);
  if (w != _w || h != _h || (!_vt && nowMs() > _retry)) {
    if (![self open:w height:h]) return NO;
    key = YES;
  }
  CVPixelBufferRef px = NULL;
  if (CVPixelBufferPoolCreatePixelBuffer(NULL, _pool, &px) != kCVReturnSuccess) return NO;
  double at = nowMs();
  if (VTPixelTransferSessionTransferImage(_copy, src, px) != noErr) {
    CVPixelBufferRelease(px);
    return NO;
  }
  FrameHead head = {.key = key, .codec = _codec, .turn = turn, .seq = seq, .at = at, .w = (uint32_t)w,
                    .h = (uint32_t)h};
  void (^done)(FrameHead, NSData *) = self.onFrame;
  if (!_vt) {
    head.key = YES;
    NSData *jpeg = stillImage(px, 0, w, h, NO, 0.8);
    CVPixelBufferRelease(px);
    done(head, jpeg);
    return jpeg != nil;
  }
  NSDictionary *opt = key ? @{(id)kVTEncodeFrameOptionKey_ForceKeyFrame: @YES} : nil;
  OSStatus st = VTCompressionSessionEncodeFrameWithOutputHandler(
      _vt, px, CMTimeMake((int64_t)(at * 1000), 1000000), kCMTimeInvalid, (__bridge CFDictionaryRef)opt, NULL,
      ^(OSStatus s, VTEncodeInfoFlags flags, CMSampleBufferRef sb) {
        if (s != noErr || !sb || (flags & kVTEncodeInfo_FrameDropped)) return done(head, nil);
        CFArrayRef list = CMSampleBufferGetSampleAttachmentsArray(sb, false);
        CFDictionaryRef a = list && CFArrayGetCount(list) ? CFArrayGetValueAtIndex(list, 0) : NULL;
        FrameHead f = head;
        f.key = !(a && CFDictionaryContainsKey(a, kCMSampleAttachmentKey_NotSync));
        done(f, annexB(sb, f.key));
      });
  CVPixelBufferRelease(px);
  if (st == noErr) return YES;
  // Phiên nén chết khi máy ngủ hay đổi card đồ họa: mở phiên mới ở khung sau.
  [self close];
  return NO;
}
@end

NSData *stillImage(CVPixelBufferRef src, uint16_t turn, size_t w, size_t h, BOOL png, double quality) {
  CGImageRef full = NULL;
  if (VTCreateCGImageFromCVPixelBuffer(src, NULL, &full) != noErr || !full) return nil;
  CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef g = CGBitmapContextCreate(NULL, w, h, 8, 0, rgb,
                                         kCGImageAlphaNoneSkipFirst | (uint32_t)kCGBitmapByteOrder32Little);
  CGColorSpaceRelease(rgb);
  if (!g) {
    CGImageRelease(full);
    return nil;
  }
  CGContextSetInterpolationQuality(g, kCGInterpolationHigh);
  BOOL side = turn % 180 != 0;
  CGFloat iw = side ? h : w, ih = side ? w : h;
  CGContextTranslateCTM(g, w / 2.0, h / 2.0);
  CGContextRotateCTM(g, -turn * M_PI / 180);
  CGContextDrawImage(g, CGRectMake(-iw / 2, -ih / 2, iw, ih), full);
  CGImageRef img = CGBitmapContextCreateImage(g);
  CGContextRelease(g);
  CGImageRelease(full);
  if (!img) return nil;
  NSMutableData *out = [NSMutableData data];
  CGImageDestinationRef d = CGImageDestinationCreateWithData(
      (__bridge CFMutableDataRef)out, png ? CFSTR("public.png") : CFSTR("public.jpeg"), 1, NULL);
  BOOL ok = NO;
  if (d) {
    CGImageDestinationAddImage(d, img, (__bridge CFDictionaryRef)
      @{(id)kCGImageDestinationLossyCompressionQuality: @(quality)});
    ok = CGImageDestinationFinalize(d);
    CFRelease(d);
  }
  CGImageRelease(img);
  return ok ? out : nil;
}
