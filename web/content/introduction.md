# Giới thiệu

## Dự án này làm gì

Bạn đi trong một nơi lạ và muốn biết mình đã đi đường nào. Dự án làm việc đó cho một chiếc xe hoặc một chiếc [UAV](thuat-ngu:uav) (máy bay không người lái): tìm lại đường đi từ hai cảm biến, mà cả hai đều có sai số.

Cảm biến thứ nhất là [IMU](thuat-ngu:imu), một mạch nhỏ gắn trên xe, cảm nhận xe đang tăng tốc và quay ra sao. Cảm biến thứ hai là [GPS](thuat-ngu:gps), bộ định vị bằng vệ tinh, giống như trên điện thoại.

Hình dưới là kết quả của một lần chạy.

```hinh
ban-do
```

## Vì sao khó

Hãy tưởng tượng bạn nhắm mắt đi bộ và đếm bước. Lúc đầu bạn đoán vị trí khá đúng. Đi càng lâu, mỗi bước sai một chút cộng lại thành sai nhiều. Giờ cứ một lúc bạn mở mắt nhìn qua một tấm kính mờ: bạn biết mình đang ở khoảng nào, nhưng không rõ chính xác.

IMU giống việc đếm bước, còn GPS giống cái nhìn qua kính mờ.

| | IMU | GPS |
|---|---|---|
| Đo gì | Gia tốc và tốc độ quay | Vị trí |
| Bao lâu đo một lần | 50 lần mỗi giây | 2 lần mỗi giây |
| Điểm mạnh | Đo dày, đường đi mượt | Không [trôi](thuat-ngu:troi) theo thời gian |
| Điểm yếu | Sai số cộng dồn, lớn dần | Mỗi lần đo lệch vài mét |

Không cái nào dùng một mình là đủ. Cần một cách gộp chúng lại.

## Các thành phần

- **Đường thật:** đường xe đã đi, do máy tính tạo ra. Ta giữ nó làm đáp án.
- **IMU:** số đo mô phỏng, 50 lần mỗi giây, có thêm [nhiễu](thuat-ngu:nhieu) (sai số ngẫu nhiên).
- **GPS:** số đo vị trí mô phỏng, 2 lần mỗi giây, cũng có nhiễu.
- **Thuật toán:** nhận IMU và GPS, trả ra đường đi ước lượng. Nó không được xem đáp án.
- **Chấm điểm:** so đường ước lượng với đường thật để biết sai bao nhiêu mét.

## Sơ đồ khối

![Ba nhóm khối: nguồn tín hiệu, xử lý tín hiệu, chấm điểm](/content/img/block-diagram.svg)

### 1. Tạo đường đi thật

Máy tính vẽ sẵn một đường hình số 8 và cho xe chạy trên đó. Vì tự tạo nên ta biết chính xác ở mỗi lúc xe ở đâu, nhanh bao nhiêu và hướng nào. Đường này chỉ dùng để tạo số đo và để chấm điểm. Kích thước và tốc độ của đường là do nhóm tự chọn.

![Đường đi thật lấy từ lần chạy đã lưu](/content/img/b1-true-path.svg)

Tìm hiểu thêm: [Quỹ đạo chuẩn](/documentation/quy-dao-chuan).

### 2. IMU đo, có nhiễu trắng

IMU cho ba số: gia tốc hướng trước, gia tốc sang trái và tốc độ quay. Số đo bằng giá trị thật cộng [nhiễu trắng](thuat-ngu:nhieu-trang), tức là mỗi lần lệch ngẫu nhiên một ít, lần này không liên quan lần trước. Độ lớn của nhiễu lấy theo tờ thông số của cảm biến [MPU-6050](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf).

![Hình minh họa: giá trị thật là đường trơn, số đo IMU rung quanh nó](/content/img/b2-imu.svg)

Tìm hiểu thêm: [IMU và nhiễu trắng](/documentation/imu-va-nhieu-trang).

### 3. GPS đo

Cứ 0.5 giây GPS cho một vị trí. Mỗi điểm lệch khỏi chỗ thật vài mét, theo hướng bất kỳ. Độ lệch lấy theo con số [CEP](thuat-ngu:cep) 2.5 m của bộ thu [u-blox NEO-M8](https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf). Điểm tốt là sai số của GPS không cộng dồn theo thời gian.

![Các điểm GPS nằm rải quanh đường thật, lấy từ lần chạy đã lưu](/content/img/b3-gps.svg)

Tìm hiểu thêm: [GPS và nhiễu](/documentation/gps-va-nhieu).

### 4. Lọc nhiễu

Một [bộ lọc thông thấp](thuat-ngu:loc-thong-thap) giữ lại thay đổi chậm của tín hiệu IMU và làm yếu phần rung nhanh. Trong MATLAB, việc này nằm ở file `filter_imu_2d.m`.

![Hình minh họa: tín hiệu trước và sau khi lọc](/content/img/b4-filter.svg)

Dưới đây là tín hiệu thật sự của lần chạy đã lưu.

```hinh
tin-hieu-imu
```

> **Lưu ý:** bộ lọc làm tín hiệu sạch hơn, nhưng vị trí cuối cùng gần như không đổi. Lý do: khi cộng dồn gia tốc để ra vị trí, phần rung nhanh đã tự bị san phẳng rồi. Kết luận này khớp với bài [Ban 2013](https://www.cambridge.org/core/journals/journal-of-navigation/article/how-the-integral-operations-in-ins-algorithms-overshadow-the-contributions-of-imu-signal-denoising-using-lowpass-filters/FA780F1862A7DAF34D547075F5CAD91E).

Tìm hiểu thêm: [Lọc nhiễu bằng bộ lọc số](/documentation/loc-nhieu).

### 5. Đoán trạng thái ban đầu từ GPS

Để bắt đầu, thuật toán cần biết lúc đầu xe ở đâu, đi nhanh bao nhiêu và quay đầu về đâu. Nó không được xem đáp án. Nó nhìn vài điểm GPS đầu tiên và vẽ một đường cong trơn đi giữa các điểm đó. Từ đường cong này đoán ra [trạng thái ban đầu](thuat-ngu:trang-thai-ban-dau). File: `initial_state_2d.m`.

![Hình minh họa: một đường cong đi giữa vài điểm GPS đầu và một mũi tên chỉ hướng](/content/img/b5-init.svg)

Tìm hiểu thêm: [Factor graph](/documentation/factor-graph).

### 6. Gộp các mẫu IMU giữa hai lần có GPS

Giữa hai lần có GPS, IMU đo được 25 bước nhỏ, mỗi bước 0.02 giây. Thay vì xử lý từng bước, ta cộng chúng thành một câu: trong nửa giây này xe quay bấy nhiêu, vận tốc đổi bấy nhiêu và đi được bấy xa. Cách này gọi là [gộp số đo IMU](thuat-ngu:gop-imu). Thuật toán cũng tính luôn câu đó đáng tin tới mức nào. File: `preintegrate_2d.m`.

![Hình minh họa: 25 bước nhỏ nối đuôi nhau được gộp thành một mũi tên lớn](/content/img/b6-preintegrate.svg)

Tìm hiểu thêm: [Gộp số đo IMU](/documentation/gop-so-do-imu).

### 7. Factor graph: chấm và dây

Mỗi lần có GPS, ta đặt một [chấm](thuat-ngu:cham): vị trí, vận tốc và hướng của xe lúc đó, đều chưa biết. Dây IMU nối hai chấm liền nhau và nói chấm sau nên nằm đâu so với chấm trước. Dây GPS nối mỗi chấm với điểm GPS của nó. Hình chấm và dây này gọi là [factor graph](thuat-ngu:factor-graph). File: `linearize_2d.m`.

![Hình minh họa: các chấm nối nhau bằng dây IMU, mỗi chấm nối tới một điểm GPS](/content/img/b7-graph.svg)

Tìm hiểu thêm: [Factor graph](/documentation/factor-graph).

### 8. Bộ giải kéo các chấm về chỗ hợp lý nhất

Hãy coi mỗi sợi dây như một chiếc lò xo. Số đo càng đáng tin thì lò xo càng cứng. Bộ giải xê dịch tất cả các chấm cùng lúc cho tới khi tổng sức căng nhỏ nhất, rồi dừng khi lượng xê dịch đã rất nhỏ. File: `fuse_2d.m`.

![Hình minh họa: các chấm ban đầu lệch được kéo dần về một đường trơn](/content/img/b8-solve.svg)

Tìm hiểu thêm: [Bộ giải](/documentation/bo-giai).

### 9. Chấm điểm

Tại mỗi thời điểm có GPS, ta đo khoảng cách giữa vị trí ước lượng và vị trí thật. Từ các khoảng cách đó tính [RMSE](thuat-ngu:rmse) và [sai số trung bình](thuat-ngu:sai-so-trung-binh). Cả hai càng nhỏ càng tốt. File: `evaluate_2d.m`.

![Hình minh họa: những đoạn ngắn nối đường ước lượng với đường thật là sai số](/content/img/b9-scoring.svg)

Tìm hiểu thêm: [Chấm điểm](/documentation/cham-diem).

## Kết quả

Bảng dưới lấy từ lần chạy đã lưu sẵn trong web.

| Cách làm | RMSE (m) | Sai số trung bình (m) |
|---|---|---|
| Chỉ dùng GPS | {{metrics.gps_only.rmse|2}} | {{metrics.gps_only.mean|2}} |
| Chỉ dùng IMU | {{metrics.imu_only.rmse|2}} | {{metrics.imu_only.mean|2}} |
| Kết hợp IMU + GPS | {{metrics.fused.rmse|2}} | {{metrics.fused.mean|2}} |

Cách đọc: số càng nhỏ thì đường tìm được càng sát đường thật. Đường “Chỉ dùng IMU” xuất phát từ cùng một phỏng đoán lấy từ GPS như thuật toán, không xuất phát từ đáp án.

**Vì sao chỉ dùng IMU lại sai tới hàng chục, hàng trăm mét?** Vận tốc ban đầu được đoán từ vài điểm GPS nên có thể lệch vài m/s. IMU chỉ đo sự thay đổi, nên khi dùng một mình thì không có gì sửa lại chỗ đoán sai đó. Ví dụ: lệch 3 m/s trong suốt 60 giây đã thành 180 m. Khi kết hợp, các điểm GPS về sau sửa được lỗi này.

```hinh
sai-so-theo-thoi-gian
```

## Baseline gồm gì và chưa gồm gì

**Baseline** là phiên bản cơ bản, làm trước để có mốc so sánh.

- **Đã gồm:** chuyển động trên mặt phẳng (2D), nhiễu trắng cho IMU và GPS.
- **Chưa gồm:** [độ lệch cố định](thuat-ngu:bias) của IMU, [mất GPS](thuat-ngu:mat-gps), [GPS báo sai](thuat-ngu:outlier), chuyển động 3D. Ba điều đầu bạn bật thử được trên trang [Mô phỏng](/mo-phong), trong nhóm "Tình huống khó". Chuyển động 3D có ở tab [Không gian (3D)](/mo-phong?view=3d) của trang đó.

Nếu được xuất phát đúng, IMU dùng một mình ở đây sẽ trôi ít hơn nhiều, vì baseline chưa có độ lệch cố định.

## Nếu muốn đọc công thức

Phần này không bắt buộc.

**Tổng độ lệch cần làm nhỏ nhất:**

$$F = \frac{1}{2}\sum (r_{IMU}^{\top} C^{-1} r_{IMU}) + \frac{1}{2}\sum \frac{\lVert p - z \rVert^2}{\sigma_{GPS}^2}$$

- $F$: tổng độ lệch, càng nhỏ thì các chấm càng khớp với số đo.
- $\sum$: cộng tất cả các sợi dây lại.
- $r_{IMU}$: độ lệch của một dây IMU, gồm 5 số (góc, hai vận tốc, hai vị trí).
- $C$: bảng cho biết 5 số đó không chắc chắn bao nhiêu ([hiệp phương sai](thuat-ngu:hiep-phuong-sai)).
- $p$: vị trí của chấm đang đoán. $z$: vị trí GPS đo được.
- $\sigma_{GPS}$: độ lệch chuẩn của GPS. GPS càng nhiễu thì số này càng lớn và dây GPS càng yếu.

**RMSE:**

$$RMSE = \sqrt{\frac{1}{K}\sum_{k=1}^{K} \lVert p_k - q_k \rVert^2}$$

- $K$: số thời điểm có GPS.
- $p_k$: vị trí ước lượng ở thời điểm thứ $k$. $q_k$: vị trí thật ở cùng thời điểm.
- $\lVert p_k - q_k \rVert$: khoảng cách giữa hai vị trí đó, đơn vị mét.

## Câu hỏi hay gặp

### Nhiễu là nhiễu gì

Là [nhiễu trắng](thuat-ngu:nhieu-trang) hình chuông (Gauss), cộng vào từng số đo của gia tốc kế, con quay và GPS. Lần đo này sai bao nhiêu không cho biết lần sau sai bao nhiêu.

### Tham số lấy ở đâu

- IMU: tờ thông số [MPU-6000/6050](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf), 400 µg/√Hz cho gia tốc kế (trang 13) và 0.005 °/s/√Hz cho con quay (trang 12).
- Đổi sang độ lệch chuẩn của mỗi mẫu: nhân với căn bậc hai của tần số lấy mẫu, theo [Kalibr](https://github.com/ethz-asl/kalibr/wiki/IMU-Noise-Model).
- GPS: CEP 2.5 m theo [u-blox NEO-M8](https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf) (trang 2), đổi sang độ lệch chuẩn khoảng 2.12 m bằng hệ số 1.18 ([cách tính CEP](https://en.wikipedia.org/wiki/Circular_error_probable)).
- Kích thước và tốc độ của đường đi: nhóm tự chọn, không lấy từ tài liệu nào.

### Giảm nhiễu bằng cách nào

Có hai lớp. Lớp một là bộ lọc số làm sạch tín hiệu IMU. Lớp hai, quan trọng hơn, là factor graph: nó gộp rất nhiều số đo lại nên các sai số ngẫu nhiên bù trừ nhau.

### Vì sao không chỉ dùng GPS

Vì mỗi điểm GPS lệch vài mét, chỉ có 2 điểm mỗi giây, và GPS một mình không đo hướng của xe. Bảng kết quả ở trên cho thấy chênh lệch bằng số.

## Đi tiếp

- [Quickstart](/quickstart): xem thuật toán chạy từng bước, tự đổi dữ liệu.
- [Glossary](/glossary): tra các thuật ngữ.
