# Kế hoạch thực hiện project — Group 5C

**Đề tài:** Factor-Graph INS/GPS Fusion  
**Thành viên:** Đào Nguyên Minh Vũ, Phan Lâm, Nguyễn Hải Phong  
**Thời gian:** Week 1 → Week 5

## Mục tiêu chung

Xây dựng bộ mô phỏng và thuật toán hợp nhất IMU/GPS, đánh giá bằng dữ liệu có nhiễu và lỗi cảm biến, hoàn thiện website và poster để báo cáo.

Mọi kết quả phải ghi rõ phiên bản dữ liệu, cấu hình cảm biến và thuật toán tương ứng.

---

## Week 1 — Hiểu bài toán và chốt baseline

### Đào Nguyên Minh Vũ

- [ ] Xác định đầu vào, đầu ra và các trạng thái cần ước lượng.
- [ ] Đọc thuật toán baseline, mô tả vai trò của trạng thái, nhân tử IMU, nhân tử GPS và thông tin khởi tạo.
- [ ] Viết sơ đồ xử lý từ dữ liệu cảm biến đến kết quả.
- [ ] Tổng hợp bản mô tả baseline ngắn để cả nhóm thống nhất.

**Bàn giao:** Bản mô tả bài toán, sơ đồ xử lý và nguyên lý thuật toán baseline.

### Phan Lâm

- [ ] Đọc bộ sinh dữ liệu và xác định các tham số cấu hình.
- [ ] Liệt kê định dạng dữ liệu, tên cột, đơn vị, hệ tọa độ và tần số lấy mẫu.
- [ ] Phân biệt dữ liệu estimator được đọc và ground truth dùng để đánh giá.
- [ ] Chuẩn bị một bộ dữ liệu baseline kèm cấu hình và seed.

**Bàn giao:** Bộ dữ liệu mẫu và mô tả giao diện dữ liệu.

### Nguyễn Hải Phong

- [ ] Thiết lập môi trường và chạy baseline từ đầu đến cuối.
- [ ] Kiểm tra khả năng đọc dữ liệu và xuất kết quả ước lượng.
- [ ] Lưu log, bảng sai số và hình kết quả của baseline.
- [ ] Viết hướng dẫn chạy để các thành viên có thể làm lại.

**Bàn giao:** Baseline chạy được, kết quả ban đầu và hướng dẫn sử dụng.

### Điều kiện hoàn thành tuần

- [ ] Cả nhóm thống nhất phạm vi generator, algorithm, giao diện dữ liệu và cách đánh giá.
- [ ] Mỗi thành viên giải thích được đầu vào, đầu ra và luồng xử lý.
- [ ] Lưu riêng phiên bản baseline để đối chiếu về sau.

---

## Week 2 — Hoàn thiện bộ sinh dữ liệu và bộ đánh giá

### Đào Nguyên Minh Vũ

- [ ] Kiểm tra mô hình số đo và các giả định của generator.
- [ ] Thống nhất GPS chỉ giữ nhiễu trắng, outlier và outage.
- [ ] Thống nhất IMU chỉ giữ nhiễu trắng và bias cố định.
- [ ] Xác định các tình huống kiểm thử và mục đích của từng tình huống.

**Bàn giao:** Đặc tả mô hình cảm biến và danh sách tình huống kiểm thử.

### Phan Lâm

- [ ] Áp dụng cấu hình cảm biến đã thống nhất vào generator.
- [ ] Chuẩn bị các trường hợp baseline, bias IMU, mất GPS, GPS outlier và lỗi kết hợp.
- [ ] Kiểm tra thời gian, đơn vị, dữ liệu thiếu và giá trị không hợp lệ.
- [ ] Lưu cấu hình và seed cho từng bộ dữ liệu.
- [ ] Soạn tài liệu data generator, gồm nguyên lý, công thức và cách sử dụng.

**Bàn giao:** Generator, các bộ dữ liệu kiểm thử và tài liệu data generator.

### Nguyễn Hải Phong

- [ ] Hoàn thiện quy trình đọc dữ liệu và kiểm tra đầu vào.
- [ ] Xây dựng hoặc rà soát bộ đánh giá vị trí ước lượng với ground truth.
- [ ] Tính riêng kết quả toàn hành trình và kết quả trong khoảng mất GPS.
- [ ] Kiểm tra bộ đánh giá bằng ví dụ đơn giản có thể tính tay.

**Bàn giao:** Bộ đánh giá, hướng dẫn sử dụng và kết quả kiểm tra.

### Điều kiện hoàn thành tuần

- [ ] Có thể tạo lại dữ liệu với cùng cấu hình và seed.
- [ ] Outage được biểu diễn bằng việc thiếu số đo GPS.
- [ ] Ground truth và nhãn lỗi được tách khỏi đầu vào estimator.
- [ ] Bộ đánh giá cho kết quả đúng trên các ví dụ kiểm tra.

---

## Week 3 — Nâng cấp và kiểm chứng thuật toán

### Đào Nguyên Minh Vũ

- [ ] Thiết kế phần ước lượng bias IMU phù hợp với mô hình bias cố định.
- [ ] Thiết kế cách giảm ảnh hưởng của GPS outlier.
- [ ] Mô tả cách thuật toán xử lý khoảng mất GPS.
- [ ] Viết rõ hàm mục tiêu, các giả định và giới hạn.
- [ ] Hoàn thiện tài liệu algorithm.

**Bàn giao:** Đặc tả thuật toán nâng cấp và tài liệu algorithm.

### Phan Lâm

- [ ] Chuẩn bị dữ liệu cho các thử nghiệm so sánh.
- [ ] Chạy baseline và thuật toán nâng cấp trên cùng dữ liệu, cấu hình và seed.
- [ ] Thử nhiều seed để kiểm tra mức độ ổn định.
- [ ] Tổng hợp kết quả, bao gồm cả trường hợp bản nâng cấp chưa tốt hơn baseline.

**Bàn giao:** Bảng so sánh, dữ liệu đánh giá và cấu hình tương ứng.

### Nguyễn Hải Phong

- [ ] Tích hợp các cải tiến vào chương trình.
- [ ] Kiểm tra trên chuyển động đơn giản và các tình huống lỗi.
- [ ] Đảm bảo estimator chạy được từ các file trao đổi đã thống nhất.
- [ ] Lưu kết quả, log và hướng dẫn chạy phiên bản nâng cấp.

**Bàn giao:** Thuật toán nâng cấp chạy được và bộ kết quả kiểm chứng.

### Điều kiện hoàn thành tuần

- [ ] Có kết quả so sánh baseline với bản nâng cấp.
- [ ] Kết quả được gắn với đúng phiên bản generator.
- [ ] Phân biệt kết quả batch smoothing với xử lý trực tuyến.
- [ ] Chuẩn bị phiên bản code để đánh dấu final theo lịch nộp.

---

## Week 4 — Test chéo và hoàn thiện website

### Đào Nguyên Minh Vũ

- [ ] Thống nhất với các nhóm khác về giao diện dữ liệu và tiêu chí pass/failed.
- [ ] Phân tích các trường hợp thuật toán xử lý chưa tốt.
- [ ] Ghi nguyên nhân đã xác định, phần còn chưa rõ và hướng khắc phục.
- [ ] Rà soát tính chính xác của nội dung kỹ thuật trên website.

**Bàn giao:** Nhận xét test chéo và nội dung giải thích kỹ thuật.

### Phan Lâm

- [ ] Đóng gói dữ liệu thử thách để trao đổi với nhóm khác.
- [ ] Kèm mô tả dữ liệu, đơn vị, hệ tọa độ và thông tin cảm biến được phép cung cấp.
- [ ] Giữ ground truth riêng để đánh giá.
- [ ] Tiếp nhận dữ liệu bên ngoài và kiểm tra khả năng tương thích.
- [ ] Tổng hợp báo cáo test chéo từ kết quả thực tế.

**Bàn giao:** Gói dữ liệu trao đổi và báo cáo test chéo.

### Nguyễn Hải Phong

- [ ] Chạy thuật toán trên dữ liệu các nhóm khác cung cấp.
- [ ] Lưu log, đầu ra và lỗi phát sinh.
- [ ] Hoàn thiện website tĩnh với `index.html` ở thư mục gốc.
- [ ] Đưa bài toán, nguyên lý, tài liệu và kết quả đã kiểm chứng lên website.
- [ ] Kiểm tra website trên máy khác và rà soát nội dung trước khi công khai.

**Bàn giao:** Kết quả chạy dữ liệu bên ngoài và website hoàn chỉnh.

### Điều kiện hoàn thành tuần

- [ ] Có báo cáo test chéo dựa trên dữ liệu thực sự đã nhận.
- [ ] Mỗi kết quả ghi rõ dữ liệu, phiên bản thuật toán và tiêu chí đánh giá.
- [ ] Những thay đổi sau bản final được ghi lại rõ ràng.
- [ ] Người mới có thể mở website và hiểu mục tiêu, phương pháp, kết quả của project.

---

## Week 5 — Hoàn thiện poster và chuẩn bị bảo vệ

### Đào Nguyên Minh Vũ

- [ ] Chốt nội dung giải thích bài toán và thuật toán.
- [ ] Rà soát công thức, ký hiệu, giả định và các kết luận.
- [ ] Chuẩn bị câu trả lời về bias, outlier, outage, factor graph và giới hạn của phương pháp.
- [ ] Tổ chức buổi trình bày thử để kiểm tra mức độ hiểu của cả nhóm.

**Bàn giao:** Nội dung thuyết trình và bộ câu hỏi ôn tập.

### Phan Lâm

- [ ] Đối chiếu toàn bộ số liệu trong poster và website với kết quả đã lưu.
- [ ] Chốt bảng so sánh và báo cáo test chéo.
- [ ] Kiểm tra nguồn gốc của các hình kết quả.
- [ ] Sắp xếp dữ liệu, cấu hình và kết quả để có thể truy xuất khi được hỏi.

**Bàn giao:** Bộ bằng chứng kết quả và bảng số liệu đã đối chiếu.

### Nguyễn Hải Phong

- [ ] Hoàn thiện poster A0, chỉ ghi Group 5C.
- [ ] Kiểm tra mã QR, bố cục, độ rõ của chữ và hình khi xuất PDF.
- [ ] Kiểm tra lần cuối website và hướng dẫn chạy.
- [ ] Đóng gói mã nguồn, tài liệu và các đầu ra cần nộp.
- [ ] Hoàn thiện `GROUP_INFO.md` và `AI_USAGE.md` bằng thông tin đã được nhóm xác nhận.

**Bàn giao:** Poster, website và gói nộp hoàn chỉnh.

### Điều kiện hoàn thành tuần

- [ ] Có bản mô tả baseline đã thống nhất.
- [ ] Có hai tài liệu cho data generator và algorithm.
- [ ] Có mã nguồn, hướng dẫn chạy và cấu hình đánh giá.
- [ ] Có website tĩnh và poster.
- [ ] Có báo cáo test chéo, hoặc ghi rõ nội dung còn chờ nếu chưa nhận được dữ liệu.
- [ ] Mỗi thành viên giải thích được toàn bộ luồng xử lý và phần việc của mình.

---

## Cách cập nhật tiến độ

- Chỉ đánh dấu hoàn thành khi có đầu ra để kiểm tra.
- Ghi thay đổi phân công và quyết định kỹ thuật vào work log.
- Khi gặp lỗi, ghi dữ liệu đầu vào, cấu hình, hiện tượng và cách tái hiện.
- Các thành viên hỗ trợ nhau và cùng chịu trách nhiệm về tính chính xác của bài nộp.
