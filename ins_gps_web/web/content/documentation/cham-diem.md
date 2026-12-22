# Chấm điểm

**Nói ngắn gọn:** Vì là [mô phỏng](thuat-ngu:mo-phong) nên ta biết [đường thật](thuat-ngu:duong-that). Ở mỗi lần có [GPS](thuat-ngu:gps), đo khoảng cách giữa vị trí tính được và vị trí thật, rồi gộp các khoảng cách đó thành một số.

## Ví dụ đời thường

Ném phi tiêu nhiều lần. Muốn biết ai ném giỏi hơn, đo khoảng cách từ mỗi mũi tới tâm. Một người lúc nào cũng lệch ít, người kia thường trúng nhưng đôi khi văng rất xa. Hai người có thể có cùng khoảng cách trung bình.

## Lý thuyết

### Sai số vị trí

Tại lần đo thứ $k$:

$$e_k = \sqrt{(x_k - x_k^{*})^2 + (y_k - y_k^{*})^2}$$

Dấu $*$ chỉ vị trí thật.

Đây là [sai số vị trí](thuat-ngu:sai-so-vi-tri), đơn vị mét. Ví dụ lệch 3 m về phía đông và 4 m về phía bắc thì sai số là 5 m.

### Hai cách gộp

[Sai số trung bình](thuat-ngu:sai-so-trung-binh):

$$\bar e = \frac{1}{K}\sum_{k=1}^{K} e_k$$

[RMSE](thuat-ngu:rmse), căn của trung bình bình phương:

$$\mathrm{RMSE} = \sqrt{\frac{1}{K}\sum_{k=1}^{K} e_k^2}$$

Ví dụ hai bộ, mỗi bộ năm sai số, đơn vị mét:

| Bộ | Các sai số | Trung bình | RMSE |
|---|---|---|---|
| Sai đều | 1, 1, 1, 1, 1 | 1 | 1 |
| Một lần sai to | 0, 0, 0, 0, 5 | 1 | 2.24 |

RMSE phạt nặng những lần sai to. Nó không bao giờ nhỏ hơn số trung bình. Vì đề bài hỏi RMSE, nó là số chính; số trung bình đứng bên cạnh.

### So với cái gì

Một con số đứng một mình không nói được gì. Ta so ba cách:

- Kết hợp [IMU](thuat-ngu:imu) và GPS.
- Chỉ dùng GPS: lấy thẳng số đọc.
- Chỉ dùng IMU: cộng dồn từ trạng thái đầu đoán được.

Ở lần chạy đã lưu:

| Cách | RMSE (m) | Trung bình (m) |
|---|---|---|
| Kết hợp IMU + GPS | {{metrics.fused.rmse|2}} | {{metrics.fused.mean|2}} |
| Chỉ dùng GPS | {{metrics.gps_only.rmse|2}} | {{metrics.gps_only.mean|2}} |
| Chỉ dùng IMU | {{metrics.imu_only.rmse|2}} | {{metrics.imu_only.mean|2}} |

### Nhiễu tăng thì kém đi bao nhiêu

Một lần chạy phụ thuộc may rủi của nhiễu. Vì vậy mỗi mức nhiễu được chạy 50 lần với 50 [seed](thuat-ngu:seed) khác nhau. Đường ở giữa là trung bình của 50 RMSE, dải mờ là khoảng từ mức 10 % đến mức 90 %.

```hinh
sai-so-theo-muc-nhieu
```

Cách đọc đường này: nhìn hai đường cách nhau bao nhiêu ở cùng một mức nhiễu. Đường của cách kết hợp nằm càng thấp dưới đường chỉ dùng GPS thì việc ghép IMU càng đáng. Dải mờ rộng nghĩa là kết quả phụ thuộc may rủi nhiều, khi đó một lần chạy không đủ để kết luận. Cả hai trục chia theo lũy thừa của 10 để xem được mức nhỏ và mức lớn trên cùng một hình.

Khi nhiễu GPS lớn gấp nhiều lần, hướng đầu đoán từ GPS đôi khi sai rất xa. Lúc đó bộ giải nhận ra tổng độ lệch quá lớn và giải lại từ ba hướng khác, xem trang [Bộ giải](/documentation/bo-giai). Chú thích dưới hình cho biết bao nhiêu lần chạy phải làm vậy, và còn lần nào không hội tụ.

Đề tài không truyền bit nên không có "tỉ lệ lỗi bit" đúng nghĩa. Đường này trả lời cùng câu hỏi: nhiễu tăng thì hệ thống kém đi bao nhiêu.

<details>
<summary>Phần nâng cao</summary>

Nhiều bài về định vị tính RMSE trên cả đường đi sau khi căn chỉnh hai đường với nhau. Ở đây không căn chỉnh, vì GPS đã cho vị trí trong đúng hệ trục của bản đồ. Lần chạy chưa hội tụ vẫn được tính vào thống kê: bỏ chúng đi sẽ làm kết quả đẹp hơn sự thật.

</details>

## Thử ngay

```tuong-tac
rmse
```

- Bấm "sai đều" rồi "một lần sai to": trung bình giữ nguyên, RMSE đổi.
- Kéo một thanh lên cao và xem số nào tăng nhanh hơn.

## Trong dự án này

Đường thật chỉ được đọc ở bước này. Thuật toán không nhìn thấy nó. Dữ liệu tải lên mà thiếu `ground_truth.csv` thì vẫn ra đường đi, chỉ không có điểm.

Mã giả, rồi mã MATLAB thật:

```ma-gia
cham-diem
```

```ma-nguon
cham-diem
```

### Kiểm chứng bằng dữ liệu thật

Tab "Dữ liệu thật (KITTI)" của trang [Mô phỏng](/mo-phong?view=real) chạy cùng thuật toán trên [KITTI](thuat-ngu:kitti). Ở đây không có đường thật. Đường dùng để chấm điểm là [đường tham chiếu](thuat-ngu:duong-tham-chieu), tức GPS chính xác của bản ghi. "GPS" mà thuật toán nhận là đường tham chiếu cộng nhiễu do nhóm tự thêm, nên phép thử này kiểm tra thuật toán trên chuyển động thật và tín hiệu IMU thật, chưa phải trên sai số của GPS thật. Mọi con số trong các bảng đọc từ file kết quả, không số nào gõ tay.

**Cách chia.** Bản ghi được cắt thành bảy đoạn 60 giây không chung mẫu nào. Bốn đoạn B1, B3, B5, B7 nhóm đã xem và dùng để chọn cách làm. B4 và B6 được giữ lại: thuật toán chưa từng chạy trên chúng cho đến lần tính duy nhất, và các giới hạn ở dưới được viết trước lần tính đó. B2 đã bị thấy một phần (20 giây của nó nằm trong một lần chạy thử lúc làm web), nên ghi riêng, không dùng để quyết định. Mỗi đoạn chạy với 20 hạt giống nhiễu; cùng đoạn và hạt giống thì mọi cách làm nhận cùng một GPS có nhiễu. Đây là phép thử trên những giây khác của cùng một chuyến đi, không phải chuyến khác.

**Hai mức nhiễu IMU mà thuật toán tin.** Hệ số 1 là các giá trị ghi trong file mô tả đi kèm của GTSAM, được giả định chứ chưa kiểm chứng cho cảm biến này. Hệ số {{real:grid.chosen_k}} là số nhóm chọn trên các đoạn đã xem, bằng quy tắc chỉ dùng GPS có nhiễu và IMU, không dùng đường tham chiếu: lấy hệ số làm tổng chênh lệch cuối của bộ giải gần mức n/2 nhất.

Sai số trung bình (RMSE, đơn vị m) so với đường tham chiếu, trung bình trên các đoạn và hạt giống của mỗi hàng:

| Hệ số nhiễu IMU | Nhóm đoạn | Số lần chạy | Chỉ dùng GPS | Kết hợp, không chữa | Kết hợp, tìm [độ lệch cố định](thuat-ngu:bias) | Tìm độ lệch và [Huber](thuat-ngu:huber) |
|---|---|---|---|---|---|---|
| {{real:k1.imu_noise_scale}} | Đã xem (B1, B3, B5, B7) | {{real:k1.looked.runs|0}} | {{real:k1.looked.mean_rmse.gps|2}} | {{real:k1.looked.mean_rmse.plain|2}} | {{real:k1.looked.mean_rmse.offset|2}} | {{real:k1.looked.mean_rmse.huber|2}} |
| {{real:k1.imu_noise_scale}} | Giữ lại (B4, B6) | {{real:k1.clean.runs|0}} | {{real:k1.clean.mean_rmse.gps|2}} | {{real:k1.clean.mean_rmse.plain|2}} | {{real:k1.clean.mean_rmse.offset|2}} | {{real:k1.clean.mean_rmse.huber|2}} |
| {{real:k1.imu_noise_scale}} | Đã thấy một phần (B2) | {{real:k1.partly_seen.runs|0}} | {{real:k1.partly_seen.mean_rmse.gps|2}} | {{real:k1.partly_seen.mean_rmse.plain|2}} | {{real:k1.partly_seen.mean_rmse.offset|2}} | {{real:k1.partly_seen.mean_rmse.huber|2}} |
| {{real:k20.imu_noise_scale}} | Đã xem (B1, B3, B5, B7) | {{real:k20.looked.runs|0}} | {{real:k20.looked.mean_rmse.gps|2}} | {{real:k20.looked.mean_rmse.plain|2}} | {{real:k20.looked.mean_rmse.offset|2}} | {{real:k20.looked.mean_rmse.huber|2}} |
| {{real:k20.imu_noise_scale}} | Giữ lại (B4, B6) | {{real:k20.clean.runs|0}} | {{real:k20.clean.mean_rmse.gps|2}} | {{real:k20.clean.mean_rmse.plain|2}} | {{real:k20.clean.mean_rmse.offset|2}} | {{real:k20.clean.mean_rmse.huber|2}} |
| {{real:k20.imu_noise_scale}} | Đã thấy một phần (B2) | {{real:k20.partly_seen.runs|0}} | {{real:k20.partly_seen.mean_rmse.gps|2}} | {{real:k20.partly_seen.mean_rmse.plain|2}} | {{real:k20.partly_seen.mean_rmse.offset|2}} | {{real:k20.partly_seen.mean_rmse.huber|2}} |

Các tỉ số cùng đoạn và hạt giống, nhỏ hơn 1 nghĩa là cách ở tử số có sai số nhỏ hơn. Cột "không hội tụ" và "khởi động lại" đếm cả những lần chạy không thành công, không bỏ lần nào:

| Hệ số nhiễu IMU | Nhóm đoạn | Có độ lệch / không chữa | Có độ lệch / chỉ GPS | Số lần hơn chỉ GPS | Không hội tụ (không chữa / có độ lệch) | Khởi động lại (không chữa) |
|---|---|---|---|---|---|---|
| {{real:k1.imu_noise_scale}} | Đã xem (B1, B3, B5, B7) | {{real:k1.looked.ratios.offset_over_plain|2}} | {{real:k1.looked.ratios.offset_over_gps|2}} | {{real:k1.looked.better_than_gps_count.offset|0}} trên {{real:k1.looked.runs|0}} | {{real:k1.looked.not_converged.plain|0}} / {{real:k1.looked.not_converged.offset|0}} | {{real:k1.looked.restarted.plain|0}} |
| {{real:k1.imu_noise_scale}} | Giữ lại (B4, B6) | {{real:k1.clean.ratios.offset_over_plain|2}} | {{real:k1.clean.ratios.offset_over_gps|2}} | {{real:k1.clean.better_than_gps_count.offset|0}} trên {{real:k1.clean.runs|0}} | {{real:k1.clean.not_converged.plain|0}} / {{real:k1.clean.not_converged.offset|0}} | {{real:k1.clean.restarted.plain|0}} |
| {{real:k1.imu_noise_scale}} | Đã thấy một phần (B2) | {{real:k1.partly_seen.ratios.offset_over_plain|2}} | {{real:k1.partly_seen.ratios.offset_over_gps|2}} | {{real:k1.partly_seen.better_than_gps_count.offset|0}} trên {{real:k1.partly_seen.runs|0}} | {{real:k1.partly_seen.not_converged.plain|0}} / {{real:k1.partly_seen.not_converged.offset|0}} | {{real:k1.partly_seen.restarted.plain|0}} |
| {{real:k20.imu_noise_scale}} | Đã xem (B1, B3, B5, B7) | {{real:k20.looked.ratios.offset_over_plain|2}} | {{real:k20.looked.ratios.offset_over_gps|2}} | {{real:k20.looked.better_than_gps_count.offset|0}} trên {{real:k20.looked.runs|0}} | {{real:k20.looked.not_converged.plain|0}} / {{real:k20.looked.not_converged.offset|0}} | {{real:k20.looked.restarted.plain|0}} |
| {{real:k20.imu_noise_scale}} | Giữ lại (B4, B6) | {{real:k20.clean.ratios.offset_over_plain|2}} | {{real:k20.clean.ratios.offset_over_gps|2}} | {{real:k20.clean.better_than_gps_count.offset|0}} trên {{real:k20.clean.runs|0}} | {{real:k20.clean.not_converged.plain|0}} / {{real:k20.clean.not_converged.offset|0}} | {{real:k20.clean.restarted.plain|0}} |
| {{real:k20.imu_noise_scale}} | Đã thấy một phần (B2) | {{real:k20.partly_seen.ratios.offset_over_plain|2}} | {{real:k20.partly_seen.ratios.offset_over_gps|2}} | {{real:k20.partly_seen.better_than_gps_count.offset|0}} trên {{real:k20.partly_seen.runs|0}} | {{real:k20.partly_seen.not_converged.plain|0}} / {{real:k20.partly_seen.not_converged.offset|0}} | {{real:k20.partly_seen.restarted.plain|0}} |

Hai lần tính. Lần tính đầu (file `real_study.json`) là lần quyết định: mọi con số ở hai bảng trên và việc đối chiếu với giới hạn đều lấy từ đó. Lần tính thứ hai (file `real_study_v2.json`) chạy lại cùng các hạt giống và chỉ thêm sai số trung bình và sai số lớn nhất; bảng dưới đọc từ lần thứ hai. Về mã băm (SHA-256, dấu vân tay của file): Lần đầu chỉ ghi mã băm của chương trình và file số liệu sau khi tính xong, không phải trước. Lần thứ hai ghi mã băm mong đợi của ba file số liệu thay vì đo chúng. Các kiểm tra sau đó thấy các file không đổi và hai lần giống nhau từng con số, nên kết quả vẫn đứng vững. Chương trình nay đo các file trước khi tính. Mỗi ô ghi sai số trung bình / sai số lớn nhất (m), mỗi giá trị là trung bình trên các lần chạy của hàng đó.

| Hệ số nhiễu IMU | Nhóm đoạn | Chỉ dùng GPS | Kết hợp, không chữa | Kết hợp, tìm độ lệch | Tìm độ lệch và Huber |
|---|---|---|---|---|---|
| {{real:k1.imu_noise_scale}} | Đã xem (B1, B3, B5, B7) | {{real2:k1.looked.mean_mean.gps|2}} / {{real2:k1.looked.mean_max.gps|2}} | {{real2:k1.looked.mean_mean.plain|2}} / {{real2:k1.looked.mean_max.plain|2}} | {{real2:k1.looked.mean_mean.offset|2}} / {{real2:k1.looked.mean_max.offset|2}} | {{real2:k1.looked.mean_mean.huber|2}} / {{real2:k1.looked.mean_max.huber|2}} |
| {{real:k1.imu_noise_scale}} | Giữ lại (B4, B6) | {{real2:k1.clean.mean_mean.gps|2}} / {{real2:k1.clean.mean_max.gps|2}} | {{real2:k1.clean.mean_mean.plain|2}} / {{real2:k1.clean.mean_max.plain|2}} | {{real2:k1.clean.mean_mean.offset|2}} / {{real2:k1.clean.mean_max.offset|2}} | {{real2:k1.clean.mean_mean.huber|2}} / {{real2:k1.clean.mean_max.huber|2}} |
| {{real:k1.imu_noise_scale}} | Đã thấy một phần (B2) | {{real2:k1.partly_seen.mean_mean.gps|2}} / {{real2:k1.partly_seen.mean_max.gps|2}} | {{real2:k1.partly_seen.mean_mean.plain|2}} / {{real2:k1.partly_seen.mean_max.plain|2}} | {{real2:k1.partly_seen.mean_mean.offset|2}} / {{real2:k1.partly_seen.mean_max.offset|2}} | {{real2:k1.partly_seen.mean_mean.huber|2}} / {{real2:k1.partly_seen.mean_max.huber|2}} |
| {{real:k20.imu_noise_scale}} | Đã xem (B1, B3, B5, B7) | {{real2:k20.looked.mean_mean.gps|2}} / {{real2:k20.looked.mean_max.gps|2}} | {{real2:k20.looked.mean_mean.plain|2}} / {{real2:k20.looked.mean_max.plain|2}} | {{real2:k20.looked.mean_mean.offset|2}} / {{real2:k20.looked.mean_max.offset|2}} | {{real2:k20.looked.mean_mean.huber|2}} / {{real2:k20.looked.mean_max.huber|2}} |
| {{real:k20.imu_noise_scale}} | Giữ lại (B4, B6) | {{real2:k20.clean.mean_mean.gps|2}} / {{real2:k20.clean.mean_max.gps|2}} | {{real2:k20.clean.mean_mean.plain|2}} / {{real2:k20.clean.mean_max.plain|2}} | {{real2:k20.clean.mean_mean.offset|2}} / {{real2:k20.clean.mean_max.offset|2}} | {{real2:k20.clean.mean_mean.huber|2}} / {{real2:k20.clean.mean_max.huber|2}} |
| {{real:k20.imu_noise_scale}} | Đã thấy một phần (B2) | {{real2:k20.partly_seen.mean_mean.gps|2}} / {{real2:k20.partly_seen.mean_max.gps|2}} | {{real2:k20.partly_seen.mean_mean.plain|2}} / {{real2:k20.partly_seen.mean_max.plain|2}} | {{real2:k20.partly_seen.mean_mean.offset|2}} / {{real2:k20.partly_seen.mean_max.offset|2}} | {{real2:k20.partly_seen.mean_mean.huber|2}} / {{real2:k20.partly_seen.mean_max.huber|2}} |

Ở hệ số {{real:grid.chosen_k}}, trên B4 và B6, cách tìm độ lệch có RMSE nhỏ hơn cách không chữa ({{real:k20.clean.mean_rmse.offset|2}} so với {{real:k20.clean.mean_rmse.plain|2}} m) và sai số trung bình nhỏ hơn ({{real2:k20.clean.mean_mean.offset|2}} so với {{real2:k20.clean.mean_mean.plain|2}} m), nhưng sai số lớn nhất của nó lại hơi lớn hơn ({{real2:k20.clean.mean_max.offset|2}} so với {{real2:k20.clean.mean_max.plain|2}} m). Nên độ lệch cố định không giúp ở mọi mặt.

**Giới hạn viết trước, áp dụng cho B4 và B6 cùng nhau (40 lần chạy mỗi cách).** Ở hệ số 1: tỉ số "có độ lệch / không chữa" không quá 0.50. Ở hệ số {{real:grid.chosen_k}}: tỉ số "có độ lệch / chỉ GPS" không quá 0.70, hơn chỉ GPS ít nhất 32 trong 40 lần chạy, và không hội tụ nhiều nhất 2 trong 40 lần ở mỗi cách. Huber chỉ để so sánh.

Phần lệch không đổi mà thuật toán tìm ra cũng nhận một phần trọng lực khi xe nghiêng hay lên dốc, nên nó không phải độ lệch đo được của cảm biến.

## Tham số cần lưu ý

```tham-so
gps_hz
duration_s
seed
```

## Câu hỏi hay gặp

**Sao chỉ chấm ở các lần có GPS?** Ẩn số của bài toán nằm ở đó.

**RMSE nhỏ thì đường có đúng ở mọi chỗ không?** Không. Nên xem thêm sai số lớn nhất và hình [quỹ đạo](thuat-ngu:quy-dao).

**Sao chạy nhiều seed?** Một seed có thể may hoặc xui. Nhiều seed cho biết kết quả dao động bao nhiêu.

**Vì sao 50 lần?** Theo cách làm của Forster 2017, hình 7.

## Nguồn

- [Sturm 2012](https://cvg.cit.tum.de/_media/spezial/bib/sturm12iros.pdf), công thức 5: RMSE của sai số quỹ đạo.
- [Zhang và Scaramuzza 2018](https://rpg.ifi.uzh.ch/docs/IROS18_Zhang.pdf), công thức 24.
- [Wen 2020](https://arxiv.org/pdf/2004.10572), bảng 2: dùng sai số trung bình 2D.
- [Forster 2017](https://arxiv.org/pdf/1512.02363), hình 7: chạy 50 lần.
- [Geiger và cộng sự 2013](https://www.cvlibs.net/publications/Geiger2013IJRR.pdf), bài báo về bộ KITTI: thiết bị đo OXTS RT3003 có độ phân giải 0.02 m, trục x tới, y trái, z lên.
- [Trang bộ dữ liệu KITTI](https://www.cvlibs.net/datasets/kitti/): giấy phép Creative Commons BY-NC-SA 3.0, chỉ dùng cho học thuật.
- Ví dụ `IMUKittiExampleGPS.py` trong gói gtsam 4.3.0 đã cài (thư mục `gtsam/examples`), là nơi nhóm đọc các file KITTI đã chuyển. GTSAM không ghi cách chuyển.
