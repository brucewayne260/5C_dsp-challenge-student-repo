# Bức tranh chung

**Nói ngắn gọn:** dự án tìm lại đường đi của một chiếc xe từ hai cảm biến có sai số. Công việc chia làm ba chặng: tạo ra tín hiệu, xử lý tín hiệu và chấm điểm. Trang này cho bạn biết mỗi khối nhận gì và trả ra gì.

## Ví dụ đời thường

Một người đi trong rừng sương mù. Họ đếm bước và nhìn la bàn, nhờ đó luôn biết gần đúng mình đã đi thế nào. Thỉnh thoảng sương tan một chút, họ thấy một cái cây quen và biết mình đang ở quãng nào. Ghép hai nguồn tin lại, họ vẽ được đường đi tốt hơn so với chỉ tin một nguồn.

Trong dự án, việc đếm bước là [IMU](thuat-ngu:imu), còn cái cây quen là [GPS](thuat-ngu:gps).

## Lý thuyết

### Ý cơ bản

![Hình minh họa: dữ liệu đi qua ba chặng, từ nguồn tín hiệu tới chấm điểm](/content/img/doc-overview-three-steps.svg)

Đầu tiên máy tính tạo một [đường thật](thuat-ngu:duong-that). Từ đường đó nó tạo số đo IMU và GPS, có cộng thêm [nhiễu](thuat-ngu:nhieu). Thuật toán chỉ nhận hai loại số đo này. Cuối cùng, phần chấm điểm mới mở đường thật ra để so.

Vì sao phải tự tạo dữ liệu? Ngoài đời rất khó biết chính xác xe đã đi đâu. Khi tự tạo, ta có đáp án nên đo được thuật toán sai bao nhiêu.

| Khối | Nhận vào | Trả ra |
|---|---|---|
| Tạo đường thật | Hình dạng, kích thước, thời gian | Vị trí, vận tốc, hướng, gia tốc ở mỗi thời điểm |
| IMU mô phỏng | Đường thật, độ lớn nhiễu | `ax`, `ay`, `gyro`, 50 lần mỗi giây |
| GPS mô phỏng | Đường thật, độ lớn nhiễu | `x`, `y`, 2 lần mỗi giây |
| Lọc nhiễu | Số đo IMU thô | Số đo IMU đã làm mượt |
| Đoán ban đầu | Vài điểm GPS đầu | Vị trí, vận tốc, hướng lúc xuất phát |
| Gộp số đo IMU | Các mẫu IMU giữa hai lần có GPS | Một số đo gộp và độ tin cậy của nó |
| Factor graph và bộ giải | Số đo gộp, điểm GPS, đoán ban đầu | Đường đi ước lượng |
| Chấm điểm | Đường ước lượng, đường thật | RMSE và sai số trung bình |

### Bài toán viết thành công thức

Gọi $X$ là tất cả những gì cần tìm: vị trí, vận tốc và hướng của xe ở mỗi lần có GPS. Thuật toán tìm $X$ sao cho các số đo "ít bị trái ý" nhất:

$$X^{*} = \arg\min_{X} F(X)$$

- $X$: các giá trị đang thử.
- $F(X)$: tổng mức lệch giữa các giá trị đó và số đo. Càng nhỏ càng khớp.
- $\arg\min$: "giá trị của $X$ làm cho $F$ nhỏ nhất".
- $X^{*}$: kết quả.

Ví dụ, chỉ cần tìm một vị trí trên đường thẳng. Một cảm biến nói 10 m, cảm biến kia nói 12 m, hai bên đáng tin như nhau. Tổng lệch là $(x-10)^2 + (x-12)^2$, nhỏ nhất khi $x = 11$ m.

<details>
<summary>Phần nâng cao</summary>

Dự án giải một lần cho cả quãng đường, sau khi đã có đủ số đo. Vì vậy vị trí ở giữa đường được hưởng cả những số đo đến sau nó. Một hệ thống chạy trên xe đang đi chỉ có số đo đã tới, nên thường sai nhiều hơn. Muốn làm vậy thì dùng [cửa sổ trượt](thuat-ngu:cua-so-truot), chưa có trong bản cơ bản.

</details>

## Thử ngay

```tuong-tac
block-diagram
```

- Chỉ chuột (hoặc dùng phím Tab) vào khối "Gộp số đo IMU" để xem nó nhận gì và trả gì.
- Tìm khối duy nhất được đọc đường thật ngoài hai khối mô phỏng cảm biến.
- Bấm vào một khối để mở trang giải thích khối đó.

## Trong dự án này

Toàn bộ chuỗi chạy bằng MATLAB trong các thư mục `src/data_generator/baseline/`, `src/algorithm/baseline/` và `src/evaluator/`. Web chỉ gọi MATLAB và vẽ kết quả. Khi không có MATLAB, web dùng một lần chạy đã lưu sẵn.

Baseline chưa xử lý: chuyển động 3D, [độ lệch cố định](thuat-ngu:bias) của IMU, [mất GPS](thuat-ngu:mat-gps) và [GPS báo sai](thuat-ngu:outlier). Ba điều sau cùng bạn bật thử được trên trang [Mô phỏng](/mo-phong). Cách chúng làm hỏng đường đi và cách chữa: [Khi cảm biến có lỗi](/documentation/khi-cam-bien-co-loi).

```ma-gia
tat-ca
```

```ma-nguon
file:run_pipeline_2d.m
```

## Tham số cần lưu ý

```tham-so
imu_hz
gps_hz
duration_s
```

## Câu hỏi hay gặp

**Thuật toán có nhìn trộm đáp án không?** Không. Nó chỉ đọc số đo IMU và GPS. Đường thật chỉ được đọc ở bước chấm điểm.

**Vì sao không lấy trung bình vài điểm GPS là xong?** Xe đang chạy, nên trung bình nhiều điểm sẽ kéo vị trí về phía sau và cắt góc cua. IMU cho biết xe đã chuyển động thế nào giữa các điểm.

**Phần nào là xử lý tín hiệu số?** Lấy mẫu, mô hình nhiễu, bộ lọc thông thấp, cộng dồn tín hiệu rời rạc và ước lượng từ số đo có nhiễu.

**Đổi sang dữ liệu thật thì cần gì?** Cần bốn file đúng tên cột như trang [Dữ liệu và bảng tham số](/documentation/du-lieu-va-tham-so), và thông số nhiễu của cảm biến thật.

## Nguồn

- Yêu cầu về dữ liệu đầu ra và cách chấm: đề bài của môn học.
- Cách gộp số đo IMU trong factor graph: [Forster 2017](https://arxiv.org/pdf/1512.02363), công thức 27 đến 38.
- Cách giải bài toán bình phương nhỏ nhất: [Madsen 2004](https://www2.imm.dtu.dk/pubdb/edoc/imm3215.pdf), mục 3.1 và 3.2.
