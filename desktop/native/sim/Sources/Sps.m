// Bộ nén không ghi vào luồng hình rằng nó chẳng bao giờ đảo thứ tự khung. Bộ giải nén phần cứng vì thế giữ lại tới 16
// khung để phòng: hình trễ hơn một phần tư giây, và mấy khung cuối của một cú kéo không hiện ra cho tới lần động sau.
// Ở đây đọc phần đầu của SPS (H.264, mục 7.3.2.1.1 và E.1.1), giữ nguyên từng bit, rồi ghi thêm phần
// bitstream_restriction.
#import "Sps.h"

typedef struct {
  const uint8_t *in;
  size_t bits, at;
  NSMutableData *out;
  size_t put;
  BOOL bad;
} Bits;

static void put(Bits *b, uint32_t v, int n) {
  for (int i = n - 1; i >= 0; i--) {
    if (b->put % 8 == 0) [b->out increaseLengthBy:1];
    if ((v >> i) & 1) ((uint8_t *)b->out.mutableBytes)[b->put / 8] |= (uint8_t)(0x80 >> (b->put % 8));
    b->put++;
  }
}
static void putUe(Bits *b, uint32_t v) {
  int n = 32 - __builtin_clz(v + 1);
  put(b, 0, n - 1);
  put(b, v + 1, n);
}
/// Đọc mà không chép: dùng cho cờ sẽ được ghi lại bằng giá trị khác.
static uint32_t peek(Bits *b, int n) {
  uint32_t v = 0;
  for (int i = 0; i < n; i++, b->at++) {
    if (b->at >= b->bits) {
      b->bad = YES;
      return 0;
    }
    v = v << 1 | ((b->in[b->at / 8] >> (7 - b->at % 8)) & 1);
  }
  return v;
}
static uint32_t take(Bits *b, int n) {
  uint32_t v = peek(b, n);
  put(b, v, n);
  return v;
}
static uint32_t takeUe(Bits *b) {
  int zeros = 0;
  while (!b->bad && take(b, 1) == 0) if (++zeros > 31) b->bad = YES;
  return b->bad ? 0 : (uint32_t)((1ULL << zeros) - 1 + take(b, zeros));
}

NSData *inOrderSps(const uint8_t *p, size_t n) {
  NSData *same = [NSData dataWithBytes:p length:n];
  if (n < 5) return same;
  // Bỏ byte chèn 03 sau hai byte 0 để đọc được từng bit.
  NSMutableData *raw = [NSMutableData dataWithCapacity:n];
  for (size_t i = 0; i < n; i++)
    if (!(i >= 2 && p[i] == 3 && !p[i - 1] && !p[i - 2])) [raw appendBytes:p + i length:1];
  Bits b = {.in = raw.bytes, .bits = raw.length * 8, .out = [NSMutableData new]};
  take(&b, 8);
  uint32_t profile = take(&b, 8);
  take(&b, 16);
  takeUe(&b);
  if (profile == 100 || profile == 110 || profile == 122) {
    if (takeUe(&b) == 3) return same;
    takeUe(&b);
    takeUe(&b);
    take(&b, 1);
    // Bảng lượng tử riêng: bộ nén này không dùng.
    if (take(&b, 1)) return same;
  } else if (profile != 66 && profile != 77) {
    return same;
  }
  takeUe(&b);
  uint32_t order = takeUe(&b);
  if (order == 1) return same;
  if (order == 0) takeUe(&b);
  uint32_t refs = takeUe(&b);
  take(&b, 1);
  takeUe(&b);
  takeUe(&b);
  if (!take(&b, 1)) take(&b, 1);
  take(&b, 1);
  if (take(&b, 1)) for (int i = 0; i < 4; i++) takeUe(&b);
  BOOL vui = peek(&b, 1);
  put(&b, 1, 1);
  if (vui) {
    if (take(&b, 1) && take(&b, 8) == 255) take(&b, 32);
    if (take(&b, 1)) take(&b, 1);
    if (take(&b, 1)) {
      take(&b, 4);
      if (take(&b, 1)) take(&b, 24);
    }
    if (take(&b, 1)) {
      takeUe(&b);
      takeUe(&b);
    }
    if (take(&b, 1)) {
      take(&b, 32);
      take(&b, 32);
      take(&b, 1);
    }
    // Hai bộ tham số HRD: chỉ có khi phát sóng, bộ nén này không ghi.
    if (take(&b, 1) || take(&b, 1)) return same;
    take(&b, 1);
  } else {
    put(&b, 0, 8);
  }
  if (b.bad) return same;
  // Phần cũ (nếu có) bị thay: không đảo khung, giữ đúng số khung tham chiếu.
  put(&b, 1, 1);
  put(&b, 1, 1);
  putUe(&b, 0);
  putUe(&b, 0);
  putUe(&b, 16);
  putUe(&b, 16);
  putUe(&b, 0);
  putUe(&b, MAX(refs, 1u));
  put(&b, 1, 1);
  while (b.put % 8) put(&b, 0, 1);

  NSMutableData *out = [NSMutableData dataWithCapacity:b.out.length + 4];
  const uint8_t *o = b.out.bytes;
  int zeros = 0;
  for (size_t i = 0; i < b.out.length; i++) {
    if (zeros == 2 && o[i] <= 3) {
      [out appendBytes:"\x03" length:1];
      zeros = 0;
    }
    zeros = o[i] ? 0 : zeros + 1;
    [out appendBytes:o + i length:1];
  }
  return out;
}
