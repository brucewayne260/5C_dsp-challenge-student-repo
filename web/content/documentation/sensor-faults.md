# Khi cảm biến có lỗi

**Nói ngắn gọn:** Ngoài đời cảm biến không chỉ rung. IMU có thể luôn đo lệch về một phía, GPS có thể mất hẳn một lúc hoặc báo sai rất xa. Baseline không có ba lỗi này; bạn bật chúng trên trang [Mô phỏng](/mo-phong).

## Ví dụ đời thường

- Một chiếc cân lúc nào cũng báo nặng hơn 2 kg. Cân một trăm lần rồi lấy trung bình, bạn vẫn thừa đúng 2 kg.
- Xe chạy vào hầm. Bản đồ mất tín hiệu, và điện thoại chỉ còn biết đoán từ cách bạn đang chạy.
- Mười người kể lại một chuyện. Chín người kể gần giống nhau, một người kể khác hẳn. Bạn không bỏ người đó ra ngoài ngay, nhưng cũng không để họ kéo câu chuyện đi quá xa.

## Lý thuyết

### Độ lệch cố định

[Độ lệch cố định](thuat-ngu:bias) là một lượng $b$ cảm biến cộng thêm vào mọi số đo:

$$m = g + b + n$$

với $m$ là số đo, $g$ là giá trị thật, $n$ là [nhiễu trắng](thuat-ngu:nhieu-trang). Nhiễu trắng lúc dương lúc âm nên phần lớn tự bù nhau. $b$ thì luôn cùng một dấu, cộng dồn hai lần thành sai số vị trí:

$$e = \frac{1}{2} b t^2$$

Ví dụ: $b = 0.1$ m/s² và $t = 10$ s thì xe bị đặt lệch $0.5 \times 0.1 \times 100 = 5$ m. Gấp đôi thời gian thì lệch gấp bốn. Con quay lệch còn làm đường đi cong dần, vì hướng xe bị cộng sai mỗi lúc một nhiều.

**Cách chữa:** coi ba độ lệch (gia tốc hướng trước, gia tốc sang trái, tốc độ quay) là ba ẩn số nữa và tìm chúng cùng lúc với đường đi. Nhờ có GPS, thuật toán thấy được độ lệch: nó chọn bộ ba số làm đường tính từ IMU khớp với các điểm GPS tốt nhất (có nhiễu nên không khớp tuyệt đối). Không có GPS thì không phân biệt được IMU bị lệch hay xe đang thật sự tăng tốc.

### Mất GPS

Trong lúc [mất GPS](thuat-ngu:mat-gps) chỉ còn IMU dẫn đường. Thuật toán vẫn đặt chấm đều như trước, nhưng các chấm này không có dây GPS, chỉ nối với nhau bằng số đo IMU. Vùng không chắc chắn phình ra ở giữa đoạn và thu lại ở hai đầu.

Ví dụ: IMU còn lệch $0.1$ m/s² và mất GPS 15 giây. Nếu chỉ chạy tới từ đầu đoạn, sai số cuối đoạn khoảng $0.5 \times 0.1 \times 15^2 \approx 11$ m. Dự án tính cả đường một lượt, nên GPS **sau** đoạn mất cũng kéo đoạn đó về. Một hệ thống chạy trực tiếp trên xe chưa có các số đo ấy vào lúc đang ở trong hầm.

**Cách chữa:** không có nút riêng. Việc giúp được là biết độ lệch của IMU trước khi vào đoạn đó.

### GPS báo sai

[GPS báo sai](thuat-ngu:outlier) là một lần đo nhảy đi hàng chục mét. Theo [GPS.gov](https://archive.gps.gov/systems/gps/performance/accuracy/), độ chính xác GPS kém đi khi ở gần nhà cửa, cầu và cây cối. Thuật toán cơ bản làm nhỏ tổng **bình phương** độ lệch. Lấy $u$ là khoảng cách từ chấm tới số đo GPS, chia cho độ nhiễu $\sigma$ của GPS. Chi phí bình phương là $u^2/2$, và lực kéo chấm về số đo tỉ lệ với $u$: xa gấp mười thì kéo mạnh gấp mười.

[Huber](thuat-ngu:huber) giữ nguyên bình phương khi $u \le c$, còn xa hơn thì chi phí chỉ tăng theo đường thẳng:

$$\rho(u) = c\,u - \frac{c^2}{2} \quad (u > c)$$

Lực kéo khi đó đứng ở mức $c$. Trong khi giải, dây nối tới số đo đó kéo với trọng số $w = \min(1, c/u)$; bản thân số đo không bị đổi. Ví dụ: $u = 10$ (với $\sigma \approx 2.1$ m là lệch khoảng 21 m) và $c = 2.5$ thì $w = 0.25$.

Huber **làm yếu** số đo lạ chứ không xóa nó.

Bản cơ bản cũng có một thứ đỡ được phần nào: khi tổng độ lệch cuối quá lớn, [bộ giải](/documentation/bo-giai) thử lại từ các hướng xuất phát khác. Cách đó sửa được trường hợp đi nhầm hướng, còn lực kéo của từng điểm sai thì vẫn còn.

<details>
<summary>Phần nâng cao</summary>

**Sửa phép đo gộp theo độ lệch.** Gộp lại toàn bộ số đo IMU mỗi lần đổi $b$ thì chậm. Mã tính thêm ma trận $B$ (5 hàng, 3 cột) cho biết phép đo gộp đổi bao nhiêu khi $b$ đổi, rồi dùng $\text{đo} + B (b - b_0)$, với $b_0$ là độ lệch đã trừ lúc gộp. $B$ là đạo hàm đúng của chính các phép cộng trong `preintegrate_2d.m`: góc đổi $-\Delta t$ theo độ lệch con quay sau mỗi bước, gia tốc đã xoay đổi theo cả góc lẫn độ lệch gia tốc. Công thức trên là xấp xỉ bậc nhất, nên sau khi hội tụ, mã đặt $b_0 = b$, gộp lại và giải tiếp, nhiều nhất hai lần.

**Ràng buộc yếu.** Một ràng buộc rất nhẹ giữ $b$ quanh 0, rộng bằng mức lệch trong tờ thông số, để bài toán vẫn giải được khi dữ liệu không đủ nói về $b$.

**Chi phí thật và trọng số.** Trọng số chỉ dùng để lập phương trình tìm bước sửa. Bước đó được nhận hay không là theo chi phí Huber thật, không theo tổng bình phương đã nhân trọng số.

**Khi nào thử hướng khác.** Với Huber bật, điểm GPS có $u > c$ bị bỏ ra khi so tổng độ lệch với mức chờ đợi, vì chúng lớn là chuyện đã biết. Nếu hơn một phần ba số điểm như vậy thì mã vẫn thử hướng khác.

</details>

## Thử ngay

```tuong-tac
sensor-faults
```

Trên trang Mô phỏng, mỗi đường dẫn dưới đây mở sẵn một tình huống:

- [IMU bị lệch](/mo-phong?offset_ax=15&offset_ay=-10&offset_gyro=0.25), rồi [cho thuật toán tìm độ lệch](/mo-phong?offset_ax=15&offset_ay=-10&offset_gyro=0.25&estimate_offset=on).
- [Mất GPS 15 giây](/mo-phong?gap_length_s=15).
- [GPS báo sai 10 %](/mo-phong?wrong_share=10), rồi [bật Huber](/mo-phong?wrong_share=10&huber=on).

## Trong dự án này

Phần thêm nằm trong file riêng. `make_dataset_2d.m` cộng độ lệch vào số đo IMU, bỏ các lần đo GPS trong đoạn mất và làm sai một số lần đo. Thuật toán không được xem độ lệch thật hay danh sách lần đo sai; chúng chỉ dùng để chấm điểm. File `linearize_extra_2d.m` sửa các dây theo độ lệch, giảm trọng số điểm GPS ở xa và thêm ba cột cho ba ẩn số mới. Khi bật một cách chữa, lời đoán ban đầu lấy từ `initial_state_robust_2d.m`. Khi tắt hết lỗi và cách chữa, mọi con số giống hệt bản cơ bản.

Cách chữa không miễn phí. Bật tìm độ lệch khi IMU không lệch, hoặc bật Huber khi GPS không sai, có thể làm kết quả đổi một chút và kém đi. Bảng dưới là kết quả chạy sẵn: sai số vị trí ([RMSE](thuat-ngu:rmse), m) của cách kết hợp, trung bình nhiều seed. "Xấu nhất" là lần chạy tệ nhất khi có chữa. Dòng "Không lỗi" cho thấy cái giá khi bật thừa.

Seed 1 đến 20:

| Trường hợp | Không chữa | Có chữa | Xấu nhất |
|---|---|---|---|
| IMU lệch | {{fault:offset.first.plain|2}} | {{fault:offset.first.remedy|2}} | {{fault:offset.first.worst|2}} |
| Lệch và mất GPS, trong đoạn mất | {{fault:offset_gap.first.plain|2}} | {{fault:offset_gap.first.remedy|2}} | {{fault:offset_gap.first.worst|2}} |
| GPS báo sai | {{fault:wrong.first.plain|2}} | {{fault:wrong.first.remedy|2}} | {{fault:wrong.first.worst|2}} |
| Cả ba lỗi | {{fault:all.first.plain|2}} | {{fault:all.first.remedy|2}} | {{fault:all.first.worst|2}} |
| Không lỗi | {{fault:none.first.plain|2}} | {{fault:none.first.remedy|2}} | {{fault:none.first.worst|2}} |

Seed 101 đến 120, để dành, không nhìn tới lúc viết mã:

| Trường hợp | Không chữa | Có chữa | Xấu nhất |
|---|---|---|---|
| IMU lệch | {{fault:offset.held_out.plain|2}} | {{fault:offset.held_out.remedy|2}} | {{fault:offset.held_out.worst|2}} |
| Lệch và mất GPS, trong đoạn mất | {{fault:offset_gap.held_out.plain|2}} | {{fault:offset_gap.held_out.remedy|2}} | {{fault:offset_gap.held_out.worst|2}} |
| GPS báo sai | {{fault:wrong.held_out.plain|2}} | {{fault:wrong.held_out.remedy|2}} | {{fault:wrong.held_out.worst|2}} |
| Cả ba lỗi | {{fault:all.held_out.plain|2}} | {{fault:all.held_out.remedy|2}} | {{fault:all.held_out.worst|2}} |
| Không lỗi | {{fault:none.held_out.plain|2}} | {{fault:none.held_out.remedy|2}} | {{fault:none.held_out.worst|2}} |

Cách chữa đi theo lỗi: tìm độ lệch cho hai dòng đầu, Huber cho GPS báo sai, cả hai cho hai dòng cuối.

Độ lệch ở đây không đổi suốt đường chạy. Cảm biến thật còn trôi chậm, điều này dự án 2D chưa làm; [bản 3D](/documentation/mo-rong-3d) thì có.

```ma-nguon
file:linearize_extra_2d.m
```

## Tham số cần lưu ý

```tham-so
offset_ax
offset_ay
offset_gyro
gap_start_s
gap_length_s
wrong_share
wrong_min_m
wrong_max_m
huber_limit
```

Ngưỡng $c = 2.5$ là giá trị nhóm đã dùng ở tuần 2. Thư viện GTSAM mặc định 1.345, tức là làm yếu số đo sớm hơn.

## Câu hỏi hay gặp

**Sao không bỏ hẳn số đo sai?** Muốn bỏ thì phải chắc nó sai, mà một điểm xa có thể do chính đường đang tính bị lệch. Làm yếu dần thì nếu đường được sửa lại, điểm đó lấy lại trọng số.

**Độ lệch lấy từ đâu ra, có nhìn đáp án không?** Không. Thuật toán chỉ có số đo IMU và GPS. Giá trị thật chỉ hiện trong bảng để bạn so.

**Mất GPS lâu hơn thì sao?** Sai số trong đoạn mất thường lớn hơn khi mất lâu hơn, và còn tùy IMU lệch bao nhiêu. Hãy kéo thanh độ dài đoạn mất trên trang [Mô phỏng](/mo-phong) và xem thẻ kết quả.

**Vì sao có lúc bật thêm lại kém hơn một chút?** Thêm ẩn số hay đổi trọng số khi không có lỗi nghĩa là tin dữ liệu ít đi mà không được lợi gì. Ở một lần chạy cụ thể, kết quả có thể lên hoặc xuống.

## Nguồn

- [Woodman 2007](https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-696.pdf), mục 4.2, trang 15 và 17: độ lệch cố định của gia tốc kế làm sai số vị trí lớn theo bình phương thời gian.
- [Datasheet MPU-6000/6050 bản 3.2](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf), trang 13 và 12: độ lệch ban đầu ±50 mg (trục X, Y) và ±20 °/s.
- [GPS.gov (bản lưu trữ)](https://archive.gps.gov/systems/gps/performance/accuracy/): độ chính xác GPS.
- [Ceres Solver, Modeling Non-linear Least Squares](http://ceres-solver.org/nnls_modeling.html), mục LossFunction: vì sao cần hàm Huber và ý nghĩa của ngưỡng.
- [Wikipedia: Huber loss](https://en.wikipedia.org/wiki/Huber_loss): công thức thường gặp, do Huber đề xuất năm 1964.
- [GTSAM, LossFunctions.h](https://github.com/borglab/gtsam/blob/develop/gtsam/linear/LossFunctions.h): ngưỡng Huber mặc định 1.345.
