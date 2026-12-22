# Chỉ dùng IMU

**Nói ngắn gọn:** [IMU](thuat-ngu:imu) chỉ cho biết xe tăng tốc và quay thế nào. Muốn ra vị trí phải cộng dồn các số đó. Sai một chút ở mỗi bước, hoặc sai lúc bắt đầu, thì càng về sau càng lệch xa.

## Ví dụ đời thường

Bạn nhắm mắt đi trong sân trường và đếm bước. Lúc đầu bạn đoán khá đúng mình đang ở đâu. Nhưng nếu ngay từ đầu bạn quay mặt lệch một chút, thì đi càng xa càng lạc. Không có ai nhắc thì bạn không tự sửa được.

## Lý thuyết

### Cộng dồn hai lần

Giữa hai mẫu cách nhau $\Delta t$ giây:

$$\theta_{k+1} = \theta_k + \omega \, \Delta t$$
$$v_{k+1} = v_k + a \, \Delta t$$
$$p_{k+1} = p_k + v_k \, \Delta t + \frac{1}{2} a \, \Delta t^2$$

Chỉ số $k$ là mẫu đang có, $k+1$ là mẫu tiếp theo.

- $\theta$: [góc hướng](thuat-ngu:goc-huong); $\omega$: tốc độ quay, do [con quay](thuat-ngu:con-quay) đo.
- $a$: gia tốc theo [trục bản đồ](thuat-ngu:truc-ban-do). [Gia tốc kế](thuat-ngu:gia-toc-ke) đo theo [trục xe](thuat-ngu:truc-xe), nên phải quay nó một góc $\theta$ trước khi cộng.
- $v$, $p$: vận tốc và vị trí.

Mã dùng quy tắc hình thang: lấy trung bình của hai mẫu liền nhau rồi nhân $\Delta t$. Việc cộng dồn như vậy gọi là [tích phân](thuat-ngu:tich-phan).

Ví dụ: xe đứng yên, sau đó tăng tốc đều 2 m/s² trong 3 giây. Vận tốc thành 6 m/s, quãng đường là 9 m.

### Sai số từ đâu ra

**Sai lúc bắt đầu.** IMU không biết xe đang ở đâu, chạy nhanh bao nhiêu, quay hướng nào. Nếu vận tốc đầu sai $\delta v$ thì sau $t$ giây vị trí lệch thêm:

$$e(t) = \delta v \cdot t$$

Ví dụ: sai 1 m/s, sau 60 giây lệch 60 m. Sai hướng cũng vậy: đi 5 m/s mà hướng lệch 10 độ thì vận tốc lệch khoảng 0.87 m/s, sau 60 giây lệch hơn 50 m.

**Nhiễu của cảm biến.** [Nhiễu trắng](thuat-ngu:nhieu-trang) lúc cộng lúc trừ nên triệt tiêu một phần, nhưng không hết. Với nhiễu gia tốc kế có [độ lệch chuẩn](thuat-ngu:do-lech-chuan) $\sigma$ mỗi mẫu, độ lệch chuẩn của vị trí trên một trục là:

$$\sigma_p(t) \approx \sigma \sqrt{\frac{\Delta t}{3}} \; t^{1.5}$$

Thời gian dài gấp 4 thì sai số loại này gấp 8. Con số này mới chỉ tính gia tốc kế. Nhiễu con quay làm hướng lệch dần và góp thêm sai số.

<details>
<summary>Phần nâng cao</summary>

Vị trí sau thời gian $t$ là tổng các mẫu nhiễu, mẫu càng sớm được tính càng lâu: $p(t) \approx \Delta t^2 \sum_{i=1}^{n} (n - i) \, \varepsilon_i$, với $n = t/\Delta t$. Các mẫu độc lập nên phương sai cộng lại:

$$\sigma_p^2 = \Delta t^4 \sigma^2 \sum_{k=0}^{n-1} k^2 \approx \Delta t^4 \sigma^2 \frac{n^3}{3} = \sigma^2 \frac{\Delta t \, t^3}{3}$$

Đây chính là công thức 18 của Woodman 2007, viết theo nhiễu của từng mẫu.

</details>

## Thử ngay

```tuong-tac
imu-drift
```

- Chọn "sai vận tốc đầu": các đường tách ra đều, thẳng theo thời gian.
- Chọn "nhiễu gia tốc": đường đi ngẫu nhiên, độ xòe tăng nhanh dần.
- So độ xòe đo được với đường lý thuyết.

## Trong dự án này

Đường "Chỉ dùng IMU" bắt đầu từ trạng thái **đoán từ [GPS](thuat-ngu:gps)**, giống hệt cách kết hợp. Không cách nào được biết [đường thật](thuat-ngu:duong-that).

Ở lần chạy đã lưu, vận tốc đầu đoán được là ({{initial.vx|2}}; {{initial.vy|2}}) m/s, lệch vận tốc thật tới vài mét mỗi giây. Trang [Quickstart](/quickstart) tính đúng độ lệch này cho từng lần chạy. Chính phần sai này làm đường chỉ dùng IMU lệch xa: [RMSE](thuat-ngu:rmse) là {{metrics.imu_only.rmse|2}} m.

Nếu cho biết đúng trạng thái đầu thì IMU trong [mô phỏng](thuat-ngu:mo-phong) này lệch ít hơn nhiều, vì baseline không có [độ lệch cố định](thuat-ngu:bias). IMU thật có độ lệch đó, nên ngoài đời còn tệ hơn; bạn bật thử được trên trang [Mô phỏng](/mo-phong).

Trạng thái đầu được đoán như sau (mã giả):

```ma-gia
khoi-tao
```

Còn đây là đoạn cộng dồn IMU từ trạng thái đó:

```ma-nguon
file:imu_only_2d.m
```

## Tham số cần lưu ý

```tham-so
imu_hz
sigma_accel
sigma_gyro
gps_start_points
```

## Câu hỏi hay gặp

**Sao IMU đo dày mà vẫn sai nhiều?** Đo dày chỉ giúp theo kịp chuyển động. Nó không cho biết vị trí, nên sai số không có gì kéo lại.

**Lọc nhiễu có cứu được không?** Không. Phần sai lớn nhất ở đây là do trạng thái đầu, bộ lọc không chạm tới nó.

**Sao không lấy trạng thái đầu từ đáp án?** Ngoài đời không có đáp án. Lấy như vậy thì so sánh không công bằng.

**Vậy IMU dùng để làm gì?** Trong khoảng ngắn nó rất mượt và đúng, nên nó nối các điểm GPS lại. Xem [Factor graph](/documentation/factor-graph).

## Nguồn

- [Woodman 2007, An introduction to inertial navigation](https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-696.pdf), công thức 18, trang 16: sai số vị trí lớn theo $t^{1.5}$.
- [Datasheet MPU-6000/6050 bản 3.2](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf), trang 12 và 13: mức nhiễu của cảm biến.
