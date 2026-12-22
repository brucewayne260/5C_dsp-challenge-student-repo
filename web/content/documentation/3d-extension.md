# Mở rộng 3D

**Nói ngắn gọn:** ngoài bản cơ bản trên mặt phẳng, tuần 2 đã thử một bản ba chiều khó hơn, IMU 100 Hz và GPS 1 Hz. Bản đó có thêm độ lệch cố định của IMU, GPS báo sai, mất GPS và ăng-ten đặt lệch. Mọi con số trên trang này là kết quả tuần 2 của bản 3D, không so trực tiếp được với bản 2D.

## Ví dụ đời thường

Một chiếc cân lúc nào cũng báo nặng hơn 2 kg. Cân nhiều lần rồi lấy trung bình cũng không hết 2 kg đó, bạn phải biết nó lệch bao nhiêu để trừ đi. Đó là [độ lệch cố định](thuat-ngu:bias). IMU rẻ có lỗi kiểu này, và so với baseline 2D đó là khác biệt lớn nhất của bản 3D. Mô phỏng 2D giờ cũng [bật thử được](/documentation/khi-cam-bien-co-loi) lỗi này.

## Lý thuyết

### Những gì thêm vào

- **Ba chiều:** IMU đo ba trục gia tốc và ba trục quay. Gia tốc kế còn cảm thấy cả trọng lực, nên phải biết xe đang nghiêng thế nào để trừ đi.
- **Độ lệch cố định:** thêm vào số đo một lượng gần như không đổi.
- **GPS báo sai:** vài lần đo lệch hàng chục mét.
- **Mất GPS:** một khoảng không có số đo nào, như khi đi qua hầm.
- **Lệch ăng-ten:** GPS đo vị trí của ăng-ten, cách IMU vài chục xăng-ti-mét.

### Mô hình đo

$$f = R^{\top}(a - g) + b + n$$

- $f$: số đọc gia tốc kế (ba số).
- $R$: ma trận cho biết xe đang quay và nghiêng thế nào.
- $a$: gia tốc thật. $g$: trọng lực, khoảng 9.81 m/s² hướng xuống.
- $b$: độ lệch cố định. $n$: nhiễu trắng.

Vì sao độ lệch nguy hiểm: cộng dồn hai lần thì sai số vị trí xấp xỉ $\frac{1}{2} b t^2$. Ví dụ $b = 0.2$ m/s² và $t = 120$ s cho khoảng 1.4 km.

<details>
<summary>Phần nâng cao</summary>

Cách xử lý của bản 3D: coi độ lệch là ẩn số ở mỗi chấm, cho phép đổi chậm. Để chống GPS báo sai, dùng [hàm Huber](thuat-ngu:huber): độ lệch nhỏ tính theo bình phương, độ lệch lớn chỉ tính theo đường thẳng, nên một điểm sai không kéo lệch cả đường. Hướng trong không gian cần cả ba góc, hoặc [quaternion](thuat-ngu:quaternion).

</details>

## Thử ngay

Bảng dưới là sai số vị trí trên mặt đất ([RMSE](thuat-ngu:rmse), m) của bốn kịch bản tuần 2.

| Kịch bản | Thuật toán mốc | Chỉ GPS | Có cải tiến, tự đoán ban đầu |
|---|---|---|---|
| Lý tưởng | 0.003 | 2.46 | 0.65 |
| Chính: IMU rẻ, 3 % GPS sai, mất GPS 15 giây | 29.39 | 6.63 | 0.91 |
| Đường hầm: mất GPS 30 giây | 43.19 | 7.11 | 1.30 |
| Nhiều lỗi GPS: 10 % sai | 27.12 | 9.03 | 0.79 |

![Sai số qua từng bước cải tiến ở bốn kịch bản, trục đứng theo thang log](/content/img/3d/improvement-steps.png)

[Mở hình ở cỡ lớn](/content/img/3d/improvement-steps.png). Trong hình, S1 là kịch bản lý tưởng, S2 là kịch bản chính, S3 là đường hầm, S4 là nhiều lỗi GPS.

1. Bước cải tiến nào làm sai số giảm mạnh nhất ở ba kịch bản IMU rẻ? (Đáp án: ước lượng độ lệch cố định. Ở kịch bản chính, sai số từ 29.4 m còn 1.44 m.)
2. Ở kịch bản nào bản cải tiến thua thuật toán mốc? (Đáp án: kịch bản lý tưởng.)
3. Vì sao thuật toán mốc thua cả GPS một mình khi IMU rẻ? (Gợi ý: nó tin IMU mà không biết IMU bị lệch.)

## Trong dự án này

Dữ liệu 3D do mã MATLAB trong `src/data_generator/advanced/` tạo ra, phần cải tiến viết trong `src/algorithm/advanced/`. Trên trang Mô phỏng, tab [Không gian (3D)](/mo-phong?view=3d) cho bạn đổi thiết lập của bản 3D và xem kết quả. Tab đó chạy lại cùng cách làm trên dữ liệu bạn chọn, còn các con số trong trang này là kết quả đã ghi của tuần 2.

Những điều tuần 2 cũng cho thấy, cần nói thẳng:

- Ở kịch bản lý tưởng, bản cải tiến vẫn kém thuật toán mốc.
- Các số trên là giải lại cả quãng đường sau khi chạy xong. Khi chạy tức thời bằng [cửa sổ trượt](thuat-ngu:cua-so-truot) 20 giây, kịch bản đường hầm sai 14.2 m, tệ hơn chỉ dùng GPS.
- Hàm Huber giúp nhiều khi GPS sai nhiều, nhưng ở kịch bản đường hầm, sai số trong lúc mất sóng tăng từ 0.39 lên 1.89 m.
- Mỗi kịch bản mới chạy với một seed, nên chưa loại được khả năng may rủi.

## Tham số cần lưu ý

Bảng tham số của trang [Dữ liệu và bảng tham số](/documentation/du-lieu-va-tham-so) chỉ dành cho bản 2D. Một số thiết lập của bản 3D:

| Tham số | Giá trị |
|---|---|
| Tần số IMU, GPS | 100 Hz, 1 Hz |
| Thời gian chạy | 120 s |
| Độ lệch cố định của gia tốc kế | 0.10 đến 0.20 m/s² |
| Độ lệch cố định của con quay | 0.20 đến 0.30 °/s |
| Nhiễu GPS trên mặt đất | 1.5 m nhiễu trắng và 1.0 m trôi chậm |
| Lệch ăng-ten | 30 cm phía trước, 50 cm phía trên |

Các giá trị này do nhóm đặt cho mô phỏng, chưa có nguồn.

## Câu hỏi hay gặp

**Vì sao bản cơ bản không làm luôn 3D?** Đề bài yêu cầu bản cơ bản trên mặt phẳng. Làm 2D trước giúp hiểu và kiểm tra từng bước.

**Độ lệch cố định khác nhiễu trắng thế nào?** Nhiễu trắng đổi mỗi mẫu và phần lớn tự bù trừ. Độ lệch giữ nguyên dấu nên cộng dồn mãi.

**Số 0.91 m của bản 3D có so được với bản 2D không?** Không. Khác đường đi, tần số, loại nhiễu và cách chấm.

## Nguồn

- Kết quả: bảng và hình của tuần 2 trong dự án (`reports/baseline-3d.md`, `artifacts/3d-results/results.csv`).
- Các tham số mô phỏng 3D: chưa có nguồn ngoài.
