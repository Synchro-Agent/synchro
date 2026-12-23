#import <Foundation/Foundation.h>

/// SPS (kể cả byte đầu của NAL) có thêm lời khai "hình ra đúng thứ tự nén". Dạng lạ thì trả nguyên bản.
NSData *inOrderSps(const uint8_t *p, size_t n);
