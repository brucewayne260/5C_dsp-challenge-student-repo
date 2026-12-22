# GPS và nhiễu

**Nói ngắn gọn:** GPS cho biết xe đang ở đâu trên bản đồ, nhưng mỗi lần đo lệch vài mét. Ưu điểm lớn là sai số không cộng dồn theo thời gian. Độ lệch được mô tả bằng con số CEP trong tờ thông số.

## Ví dụ đời thường

Mở bản đồ trên điện thoại khi đứng yên, chấm xanh vẫn nhảy qua lại quanh chỗ bạn đứng. Bạn không đi đâu cả, đó là sai số của phép đo. Vòng tròn mờ quanh chấm là cách điện thoại nói "tôi không chắc, bạn ở đâu đó trong này".

## Lý thuyết

### GPS đo gì

[GPS](thuat-ngu:gps) nghe tín hiệu từ nhiều vệ tinh rồi tính ra vị trí. Trong dự án, mỗi lần đo là một cặp `x`, `y` trên bản đồ, 2 lần mỗi giây. Một điểm GPS không cho biết xe đang quay đầu về đâu.

### Mô hình nhiễu

$$z_x = x + \sigma n_1, \quad z_y = y + \sigma n_2$$

- $z_x, z_y$: số đọc GPS.
- $x, y$: vị trí thật.
- $\sigma$: [độ lệch chuẩn](thuat-ngu:do-lech-chuan) mỗi trục, m.
- $n_1, n_2$: hai số ngẫu nhiên hình chuông, độ lệch chuẩn bằng 1.

### CEP là gì

Tờ thông số thường ghi [CEP](thuat-ngu:cep): bán kính vòng tròn quanh vị trí thật chứa **một nửa** số lần đo. CEP 2.5 m **không** có nghĩa là lần đo nào cũng nằm trong 2.5 m. Nửa còn lại nằm ngoài, một số ít lệch xa hơn nhiều.

![Hình minh họa: các lần đo quanh vị trí thật, vòng trong chứa một nửa số điểm, vòng ngoài có bán kính gấp đôi](/content/img/doc-gps-cep-circle.svg)

Khi hai trục nhiễu như nhau và độc lập, tỉ lệ số lần đo nằm trong bán kính $r$ là:

$$P(r) = 1 - e^{-r^2 / (2 \sigma^2)}$$

Đặt $P = 0.5$ và giải ra được $r = 1.1774 \sigma$. Vậy:

$$\sigma = \frac{CEP}{1.1774}$$

Ví dụ: CEP 2.5 m cho $\sigma \approx 2.12$ m. Thay $r = 5$ m (gấp đôi CEP) vào công thức thì được khoảng 0.94, tức cứ 100 lần đo có chừng 6 lần lệch quá 5 m.

<details>
<summary>Phần nâng cao</summary>

Khoảng cách từ số đọc tới vị trí thật không theo hình chuông mà theo phân bố Rayleigh, vì nó là căn của tổng hai bình phương. Đó là nguồn gốc của công thức $P(r)$ ở trên.

Bản cơ bản coi mỗi lần đo độc lập. [Bản 3D](/documentation/mo-rong-3d) của dự án còn mô phỏng thêm một phần lệch trôi chậm, mà lấy trung bình không khử được.

Bộ thu đo được nhanh hơn nhiều so với 2 lần mỗi giây. Con số 2 Hz là do đề bài chọn.

</details>

## Thử ngay

```tuong-tac
cep-circle
```

- Đổi CEP và xem đám điểm phình ra, co lại.
- Đếm tỉ lệ điểm nằm trong vòng tròn: nó ở gần 50 phần trăm dù CEP bằng bao nhiêu.
- Tạo lại đám điểm vài lần: tỉ lệ đo được đổi một chút quanh 50.

## Trong dự án này

File `generate_gps_2d.m` lấy vị trí thật tại các thời điểm có GPS và cộng nhiễu. Nhiễu GPS dùng một chuỗi ngẫu nhiên riêng, nên đổi tần số IMU không làm đổi số đọc GPS. Thuật toán dùng $\sigma$ để quyết định dây GPS kéo mạnh hay yếu.

Baseline không có [GPS báo sai](thuat-ngu:outlier) và [mất GPS](thuat-ngu:mat-gps), nhưng bạn bật thử được trên trang [Mô phỏng](/mo-phong). [Khoảng lệch ăng-ten](thuat-ngu:lever-arm) thì chưa mô phỏng. Cách chúng làm hỏng đường đi và cách chữa: [Khi cảm biến có lỗi](/documentation/khi-cam-bien-co-loi).

```ma-nguon
file:generate_gps_2d.m
```

## Tham số cần lưu ý

```tham-so
gps_hz
gps_cep_m
gps_sigma
seed
```

## Câu hỏi hay gặp

**Sao không dùng thẳng CEP làm $\sigma$?** Hai con số khác nghĩa. CEP là bán kính chứa một nửa số điểm trên mặt phẳng, $\sigma$ là độ lệch trên một trục.

**GPS không trôi thì sao không dùng mình nó?** Nó nhiễu vài mét và thưa. Đường nối các điểm GPS ngoằn ngoèo, và không cho biết hướng xe.

**Điện thoại thì chính xác cỡ nào?** Theo trang GPS.gov, điện thoại thường đúng trong bán kính 4.9 m khi trời thoáng. Gần nhà cao, cầu, cây thì kém hơn.

**2.5 m là số của thiết bị nào?** Bộ thu u-blox NEO-M8, theo tờ tóm tắt sản phẩm của hãng.

## Nguồn

- [u-blox NEO-M8 product summary](https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf), trang 2: CEP 2.5 m.
- Hệ số 1.1774 bằng $\sqrt{2 \ln 2}$, được suy ra ngay trên trang này. [Wikipedia: Circular error probable](https://en.wikipedia.org/wiki/Circular_error_probable) ghi số làm tròn là 1.18.
- [GPS.gov, bản lưu trữ](https://archive.gps.gov/systems/gps/performance/accuracy/): độ chính xác của điện thoại.
