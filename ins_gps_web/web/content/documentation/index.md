# Documentation

Phần này giải thích từng mảnh của dự án, đi từ nền tảng lên cao. Bạn chưa biết gì về IMU hay GPS vẫn đọc được. Nếu chỉ muốn nhìn toàn cảnh, hãy đọc [Giới thiệu](/gioi-thieu). Nếu muốn xem thuật toán chạy, mở [Quickstart](/quickstart).

## Thứ tự nên đọc

| Trang | Bạn sẽ hiểu |
|---|---|
| [Bức tranh chung](/documentation/buc-tranh-chung) | Dữ liệu đi từ đâu tới đâu, mỗi khối nhận gì và trả gì |
| [Hệ trục và trạng thái của xe](/documentation/he-truc-va-trang-thai) | Cách ghi xe đang ở đâu, đi nhanh thế nào, quay về đâu |
| [Quỹ đạo chuẩn](/documentation/quy-dao-chuan) | Đường đi dùng làm đáp án được tạo ra ra sao |
| [IMU và nhiễu trắng](/documentation/imu-va-nhieu-trang) | IMU đo gì và sai thế nào |
| [GPS và nhiễu](/documentation/gps-va-nhieu) | GPS đo gì và sai thế nào |
| [Chỉ dùng IMU](/documentation/chi-dung-imu) | Vì sao cộng dồn số đo thì sai số lớn dần |
| [Lọc nhiễu bằng bộ lọc số](/documentation/loc-nhieu) | Bộ lọc làm được gì và không làm được gì |
| [Gộp số đo IMU](/documentation/gop-so-do-imu) | Vì sao nhiều mẫu được gộp thành một |
| [Factor graph](/documentation/factor-graph) | Cách viết bài toán thành các chấm và dây |
| [Bộ giải](/documentation/bo-giai) | Máy tìm lời giải bằng cách nào |
| [Chấm điểm](/documentation/cham-diem) | Đo xem kết quả sai bao nhiêu |
| [Dữ liệu và bảng tham số](/documentation/du-lieu-va-tham-so) | Các file dữ liệu và mọi con số đang dùng |
| [Khi cảm biến có lỗi](/documentation/khi-cam-bien-co-loi) | Độ lệch của IMU, mất GPS, GPS báo sai và cách chữa |
| [Mở rộng 3D](/documentation/mo-rong-3d) | Những gì khó hơn khi ra không gian ba chiều |

Mỗi trang đi theo cùng một trình tự: nói ngắn gọn, ví dụ đời thường, lý thuyết, thử ngay, cách dùng trong dự án, tham số, câu hỏi hay gặp và nguồn.
