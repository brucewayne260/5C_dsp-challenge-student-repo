# Lọc nhiễu bằng bộ lọc số

**Nói ngắn gọn:** Số đo [IMU](thuat-ngu:imu) rung liên tục vì [nhiễu](thuat-ngu:nhieu). Bộ lọc thông thấp giữ phần thay đổi chậm (chuyển động của xe) và bớt phần rung nhanh. Tín hiệu trông sạch hơn nhiều, nhưng vị trí cuối cùng gần như không đổi.

## Ví dụ đời thường

Muốn biết hôm nay trời nóng lên hay lạnh đi, bạn không nhìn nhiệt kế từng giây. Bạn lấy trung bình vài phút một. Các dao động lặt vặt biến mất, xu hướng hiện ra.

## Lý thuyết

### Lấy mẫu và tần số

Cảm biến đọc $f_s$ lần mỗi giây, gọi là [tần số lấy mẫu](thuat-ngu:tan-so-lay-mau). Tín hiệu lấy mẫu như vậy chỉ thể hiện được dao động chậm hơn $f_s/2$, gọi là [tần số Nyquist](thuat-ngu:nyquist). Ví dụ $f_s = 100$ Hz thì giới hạn là 50 Hz.

[Bộ lọc thông thấp](thuat-ngu:loc-thong-thap) cho qua dao động chậm hơn [tần số cắt](thuat-ngu:tan-so-cat) $f_c$ và làm yếu dao động nhanh hơn. Dạng chung:

$$y_n = b_0 x_n + b_1 x_{n-1} + \dots - a_1 y_{n-1} - \dots$$

$x$ là đầu vào, $y$ là đầu ra, $b$ và $a$ là hệ số.

### Ba bộ lọc trong dự án

**[Trung bình trượt](thuat-ngu:trung-binh-truot).** Lấy trung bình $W$ mẫu quanh mẫu đang xét. Ví dụ $W = 3$ với ba số 2, 8, 5 thì một lượt lọc ra 5. Dự án chạy bộ lọc này hai lượt (xuôi rồi ngược), nên kết quả cuối không còn là trung bình đều của $W$ mẫu: nó lấy $2W-1$ mẫu, mẫu ở giữa nặng nhất, giảm dần về hai bên như hình tam giác.

**[FIR](thuat-ngu:fir) theo phương pháp cửa sổ.** Đầu ra là trung bình có trọng số. Trọng số lấy từ [hàm sinc](thuat-ngu:ham-sinc) (bộ lọc thông thấp lý tưởng), cắt ngắn và nhân với [cửa sổ Hamming](thuat-ngu:cua-so-hamming) cho đỡ gợn:

$$h_m = \frac{\sin(2\pi f_c m / f_s)}{\pi m} \cdot w_m$$

Sau đó chia cho tổng để tín hiệu không đổi đi qua nguyên vẹn.

**[Butterworth](thuat-ngu:butterworth) bậc 2.** Đây là bộ lọc [IIR](thuat-ngu:iir): đầu ra cũ được dùng lại, nên chỉ cần vài hệ số. Đặt $c = \tan(\pi f_c / f_s)$ và $n = 1/(1 + \sqrt{2}c + c^2)$:

$$b = n\,[c^2,\; 2c^2,\; c^2]$$

$$a = [1,\; 2n(c^2-1),\; n(1-\sqrt{2}c+c^2)]$$

Trong mã, $c$ được đặt tên là `W`. Đừng nhầm với $W$ là độ dài cửa sổ của trung bình trượt ở trên.

### Độ trễ

Lọc chỉ bằng mẫu đã qua thì đầu ra bị chậm lại, gọi là [độ trễ](thuat-ngu:do-tre). Dự án lọc xuôi rồi lọc ngược lại, hai lần trễ triệt tiêu nhau. Cái giá là phải có sẵn cả bản ghi, nên **cách này không chạy trực tiếp trên xe đang đi được**.

<details>
<summary>Phần nâng cao</summary>

Lọc hai chiều làm độ lợi bị bình phương: tại $f_c$, Butterworth một lần giữ khoảng 0.71 biên độ, hai lần còn 0.5. Ở hai đầu bản ghi, mã nối thêm một đoạn lật gương và đặt trạng thái đầu của bộ lọc theo mẫu đầu, để mép không bị méo. Độ dài FIR được chọn theo $f_c$: tần số cắt càng thấp thì bộ lọc càng dài.

</details>

## Thử ngay

```tuong-tac
filter
```

- Hạ tần số cắt xuống thấp: tín hiệu rất mượt, nhưng các khúc cua bị làm tù đi.
- Nâng lên cao: gần như không lọc.
- Đổi loại bộ lọc và so hình [đáp ứng tần số](thuat-ngu:dap-ung-tan-so).

## Trong dự án này

Ba kênh `ax`, `ay`, `gyro` được lọc trước khi gộp. Thuật toán vẫn tính độ tin cậy bằng nhiễu của mẫu **chưa lọc**.

Kết quả thật là bộ lọc làm tín hiệu sạch hơn nhưng hầu như không làm vị trí cuối tốt hơn khi chỉ có [nhiễu trắng](thuat-ngu:nhieu-trang). Việc cộng dồn gia tốc vốn đã làm mượt rất mạnh, và phần giảm sai số chính là của [factor graph](thuat-ngu:factor-graph). Các bài báo không thống nhất: Ban 2013 cho rằng lọc IMU không cải thiện rõ INS/GPS, còn Baselga 2009 thấy có ích khi thiết bị rung mạnh do người cầm đi bộ. Chúng tôi mới đọc phần tóm tắt của hai bài.

Mã giả, rồi mã MATLAB thật:

```ma-gia
loc-nhieu
```

```ma-nguon
loc-nhieu
```

## Tham số cần lưu ý

```tham-so
imu_hz
filter_type
filter_cutoff_hz
filter_window
```

## Câu hỏi hay gặp

**Sao chọn cắt ở 5 Hz?** Nhóm tự chọn. Xe trong mô phỏng đổi chuyển động rất chậm so với 5 Hz.

**Lọc càng mạnh càng tốt?** Không. Cắt quá thấp sẽ xóa cả chuyển động thật.

**FIR và IIR khác gì?** FIR chỉ dùng đầu vào, luôn ổn định, thường cần nhiều hệ số. IIR dùng lại đầu ra cũ, ít hệ số hơn.

**Sao vẫn để bộ lọc nếu không giúp mấy?** Để thấy được nó làm gì và không làm gì, bằng số đo được.

## Nguồn

- [Ban 2013, Journal of Navigation](https://www.cambridge.org/core/journals/journal-of-navigation/article/how-the-integral-operations-in-ins-algorithms-overshadow-the-contributions-of-imu-signal-denoising-using-lowpass-filters/FA780F1862A7DAF34D547075F5CAD91E) (tóm tắt).
- [Baselga 2009, Journal of Navigation](https://www.cambridge.org/core/journals/journal-of-navigation/article/inertial-navigation-system-data-filtering-prior-to-gpsins-integration/0195107B55EDF3D50E908CE462B08769) (tóm tắt).
- Công thức của ba bộ lọc là kiến thức cơ bản của môn xử lý tín hiệu số; chưa có nguồn đã mở để dẫn.
