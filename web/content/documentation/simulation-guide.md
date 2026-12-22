# Hướng dẫn dùng trang Mô phỏng

Trang **Mô phỏng** cho bạn tự chỉnh cảm biến và xem thuật toán kết hợp IMU với GPS làm việc ra sao. Bài này đi qua từng phần của trang, theo từng số trong hình.

> **Lưu ý:** các con số trong hình chỉ là ví dụ. Trên máy bạn chúng có thể lệch chút.

## Bước 1. Mở trang và làm quen (tab Mặt phẳng 2D)

Mở trang [Mô phỏng](/mo-phong). Tab đầu tiên là **Mặt phẳng (2D)**.

![Tab Mặt phẳng 2D với chín vùng được đánh số](/content/img/huong-dan/01-tong-quan-2d.webp)

1. **Hàng tab**: ba tab **Mặt phẳng (2D)**, **Không gian (3D)** và **Dữ liệu thật (KITTI)**.
   - Làm: bấm tab muốn xem.
2. **Xem hướng dẫn dùng trang này**: đường dẫn về bài bạn đang đọc.
3. **Bảng điều chỉnh**: sáu nhóm **Đường đi**, **IMU**, **GPS**, **Bộ lọc**, **Bộ giải** và **Tình huống khó**.
   - Làm: bấm tiêu đề nhóm để mở hoặc gập.
4. **Bản đồ 2D (nhìn từ trên)**: đường thật và các đường ước lượng.
   - Nhìn: đường ước lượng **tốt** thì bám sát đường thật.
5. **Hình 3D (trục đứng là thời gian)**: cùng đường đi, kèm trục thời gian.
   - Làm: kéo chuột để xoay, hoặc bấm **Từ trên**, **Từ bên**, **Nghiêng**.
6. **Thanh phát lại**: nút **Phát**, thanh thời gian và ô tốc độ.
7. **Ô kết quả**: ba ô **Kết hợp IMU + GPS**, **Chỉ dùng GPS** và **Chỉ dùng IMU**, mỗi ô có **RMSE** tính bằng mét.
   - Nhìn: **RMSE** càng nhỏ càng **tốt**. Ô **Kết hợp** nhỏ hơn hai ô kia là thuật toán đang có ích.
8. **Hàng nút**: **Ghim để so sánh**, **Xem hình do MATLAB vẽ**, **Tải dữ liệu**, **Chép đường dẫn**.
9. **Thử những điều này**: các nút đặt sẵn một thí nghiệm, ví dụ **IMU bị lệch**.
   - Làm: bấm một nút rồi xem ô kết quả đổi.

> **Lưu ý:** nếu máy không chạy được MATLAB, các nút chỉnh bị khóa. Hãy chọn một **ví dụ lưu sẵn** ở đầu bảng điều chỉnh.

## Bước 2. Chỉnh thông số và phát lại

![Các thanh trượt, thanh phát lại và hàng nút](/content/img/huong-dan/02-dieu-khien-va-phat-lai.webp)

1. **Về mặc định**: nút đưa mọi thông số về giá trị ban đầu.
2. **Thanh trượt và ô số**: mỗi thông số có một thanh trượt và một ô để gõ số.
   - Làm: kéo thanh, rồi dừng tay một lúc. Trang tính lại sau đó.
   - Nhìn: ô kết quả và bản đồ đổi theo.
3. **Nút ?**: giải thích thông số bên cạnh.
4. **Phát** và thanh thời gian: cho xe chạy lại theo thời gian.
   - Làm: bấm **Phát**; bấm **Dừng** để dừng. Kéo thanh thời gian để nhảy tới giây bất kỳ.
5. **Tốc độ**: chọn 0.5x, 1x, 2x, 4x hoặc 8x.
6. **Ghim để so sánh**: giữ đường hiện tại lại.
   - Làm: ghim, chỉnh tiếp, rồi so hai đường. Bấm **Bỏ ghim** để xóa.
7. **Xem hình do MATLAB vẽ**: mở hộp thoại có hình vẽ đường đi, sai số và phổ tần số.
   - Lưu ý: lần đầu mất khoảng 20 giây.
8. **Tải dữ liệu**: tải các file kết quả của lần chạy.
9. **Chép đường dẫn**: chép địa chỉ ghi lại mọi thiết lập.
   - Làm: gửi địa chỉ cho bạn bè để họ mở đúng cảnh của bạn.

> **Cảnh báo:** trong lúc MATLAB đang vẽ hình, các thanh trượt phải chờ.

## Bước 3. Thử lỗi cảm biến và cách chữa

Mở nhóm **Tình huống khó**. Mỗi lỗi một khối, ô chọn cách chữa nằm ngay cạnh.

![Nhóm Tình huống khó, bản đồ và ô kết quả](/content/img/huong-dan/03-loi-va-khac-phuc-2d.webp)

1. **Nhóm Tình huống khó**: ba khối lỗi **IMU bị lệch**, **Mất GPS** và **GPS báo sai**. Dòng dưới tên nhóm cho biết lỗi nào đang bật.
   - Làm: kéo thanh trượt của một khối khỏi 0 để bật lỗi đó. Độ lệch có thể âm.
   - Nhìn: đường **xấu** là đường trôi dần về một phía hoặc nhảy xa.
2. **Chữa: ước lượng độ lệch IMU** và **Chữa: Huber**: hai ô chọn **Tắt** hoặc **Bật**, đặt cạnh lỗi mà chúng chữa.
   - Làm: chọn **Bật** cho cách chữa đúng với lỗi vừa bật.
   - Nhìn: đường quay về gần đường thật là chữa **được**.
3. **Bản đồ 2D**: chỗ đường bị kéo lệch khi mất GPS, và các điểm GPS báo sai.
4. **Ô kết quả**: khi mất GPS có thêm dòng **Trong đoạn mất GPS**.
   - Nhìn: số này lớn nghĩa là sai số tăng đúng ở đoạn không có GPS.
5. **Bảng độ lệch IMU**: giá trị thật và giá trị thuật toán tìm được, kèm khoảng 3σ.
   - Nhìn: hai số gần nhau là thuật toán tìm đúng.

> **Lưu ý:** **Chữa: Huber** làm yếu điểm GPS lạ chứ không xóa nó. **Chữa: ước lượng độ lệch IMU** chỉ có ích khi IMU thật sự bị lệch.

## Bước 4. Đọc các biểu đồ

![Sáu biểu đồ của tab 2D](/content/img/huong-dan/04-bieu-do-2d.webp)

1. **1. Gia tốc và tốc độ quay (IMU)**: số đo thô của IMU.
   - Nhìn: nhiễu lớn thì đường rung mạnh.
2. **2. Phổ mật độ công suất IMU**: nhiễu theo tần số, trước và sau lọc.
   - Nhìn: lọc đúng thì phần tần số cao hạ xuống.
3. **3. Sai số vị trí theo thời gian**: ba đường **Kết hợp**, **Chỉ GPS**, **Chỉ IMU**.
   - Nhìn: đường **Kết hợp** thấp nhất là **tốt**. **Chỉ IMU** thường trôi lên.
4. **4. Sai số kết hợp và dải 3σ dự đoán**: sai số so với vùng thuật toán tự dự đoán.
   - Nhìn: sai số nằm trong dải là thuật toán biết mình sai bao nhiêu. Nằm ngoài là nó tự tin quá.
5. **5. Tổng độ lệch qua từng vòng lặp**: thuật toán sửa đường đi từng bước.
   - Nhìn: đường đi xuống rồi phẳng là đã hội tụ.
6. **6. Sai số theo mức nhiễu**: chưa có số liệu cho đến khi bạn tính, xem Bước 5.

## Bước 5. Tính đường sai số theo mức nhiễu

![Điều khiển và kết quả của phép tính đường sai số](/content/img/huong-dan/05-quet-nhieu-2d.webp)

1. **Đổi nhiễu GPS / Đổi nhiễu IMU**: chọn nhiễu muốn tăng dần.
2. **Số lần chạy mỗi mức**: 10, 20 hoặc 50 lần.
   - Nhìn: chạy nhiều lần thì đường mượt hơn nhưng lâu hơn.
3. **Tính đường sai số**: MATLAB chạy từng mức nhiễu.
   - Làm: bấm một lần rồi chờ. Bấm **Dừng** nếu muốn bỏ.
4. **Biểu đồ 6**: sai số theo mức nhiễu, hai trục theo thang log.
   - Nhìn: đường **Kết hợp** nằm dưới đường **Chỉ GPS** ở mọi mức là **tốt**.
5. **Biến thiên: nhiễu GPS (N mức)**: dòng ngay dưới tên biểu đồ 6, cho biết nhiễu nào đang được đổi và có bao nhiêu mức.
   - Nhìn: dòng dưới nút **Tính đường sai số** báo **Đã chạy N trên M lần.** khi đang tính, rồi **Đã tính xong.** hoặc **Đã dừng.**

> **Cảnh báo:** phép tính này mất một lúc vì mỗi mức chạy nhiều lần. Dòng tiến độ cho biết đã chạy bao nhiêu trên tổng số lần.

## Bước 6. Tab Không gian (3D)

Bấm tab **Không gian (3D)**. Tab này dùng dữ liệu ba chiều của tuần 2, có dốc hoặc bay.

![Tab 3D: bảng điều chỉnh, hình 3D và ô kết quả](/content/img/huong-dan/06-tab-3d-tong-quan.webp)

1. **Kịch bản tuần 2**: bốn nút S1 đến S4, mỗi nút đặt sẵn cả bộ thông số.
2. **Bảng điều chỉnh**: các nhóm **Đường đi**, **IMU**, **GPS**, **Thuật toán**.
3. **Hình 3D (độ cao thật)**: đường đi với độ cao đúng tỉ lệ.
4. **Nút xem hình**: **Từ trên**, **Từ bên**, **Nghiêng**, và nút kéo giãn **1×**, **2×**, **5×**, **Tự động**.
   - Làm: kéo giãn trục đứng nếu độ cao quá nhỏ để thấy.
5. **Bản đồ 2D**: đường đi nhìn từ trên.
6. **Ô kết quả**: **Sai số ngang (RMSE)**, **Sai số 3D (RMSE)**, **Trong đoạn mất GPS**, **Sai số hướng**, **Chỉ dùng GPS** và **Chỉ dùng IMU**.
   - Nhìn: ô nào của kết hợp nhỏ hơn **Chỉ dùng IMU** và **Chỉ dùng GPS** là **tốt**. Trang nói rõ "lần này kết hợp không tốt hơn" khi không được.

> **Lưu ý:** tab 3D chỉ tính khi bạn **thả** thanh trượt, không tính lúc đang kéo. Số ở tab này không so được với số ở tab 2D.

![Năm biểu đồ của tab 3D](/content/img/huong-dan/07-tab-3d-bieu-do.webp)

1. **1. Sai số ngang theo thời gian**: có nút **Tuyến tính** và **Log**.
   - Nhìn: đoạn mất GPS được đánh dấu.
2. **2. Độ cao z theo thời gian**: so độ cao ước lượng với độ cao thật.
3. **3. Sai số hướng (yaw) theo thời gian**: hướng xe lệch bao nhiêu độ.
4. **4. Độ lệch cảm biến theo thời gian**: các độ lệch thuật toán tìm được.
5. **5. Tín hiệu IMU 3 trục (hệ trục xe)**: số đo của IMU theo ba trục.

## Bước 7. Tab Dữ liệu thật (KITTI)

Bấm tab **Dữ liệu thật (KITTI)**. Chuyển động của xe và tín hiệu IMU là thật. Nhiễu GPS do nhóm cộng thêm.

![Tab dữ liệu thật](/content/img/huong-dan/08-tab-du-lieu-that.webp)

1. **Hộp nguồn**: nói bộ dữ liệu từ đâu, giấy phép gì, cái gì thật và cái gì của nhóm.
   - Làm: mở phần **Xem nguồn, giấy phép và giới hạn** để đọc đủ.
2. **Đoạn dữ liệu**: thanh **Bắt đầu đoạn 60 giây** chọn giây bắt đầu, từ 0 đến 400, mỗi nấc 20 giây.
   - Nhìn: dòng dưới thanh phát lại cho biết đang hiện từ giây nào đến giây nào của bản ghi.
3. **GPS**: thanh **Nhiễu GPS do ta cộng thêm (sigma, mỗi trục) (m)** chỉnh mức nhiễu của GPS.
4. **Đặt hệ số nhiễu IMU là 20**: nút đặt mức thuật toán tin IMU.
   - Nhìn: nhóm chọn số 20 bằng một quy tắc không nhìn đường tham chiếu. Số 1 chỉ là giả định.
5. **Bản đồ và hình 3D**: có thêm **Đường tham chiếu (GPS chính xác)**.
6. **Ô kết quả**: **RMSE so với đường tham chiếu**.
   - Nhìn: số nhỏ là kết hợp bám sát đường tham chiếu.
7. **Tải ước lượng của nhóm (CSV)**: tải đường ước lượng của nhóm.

> **Cảnh báo:** tab này cần MATLAB và ba file KITTI nằm sẵn trong gói gtsam đã cài. Dự án không chép các file đó và không cho tải số liệu KITTI, chỉ cho tải ước lượng của nhóm. Thiếu thì tab nói rõ thiếu gì.

> **Lưu ý:** **Đường tham chiếu** là GPS chính xác của bản ghi, không phải sự thật tuyệt đối.

## Bước 8. Dùng trên điện thoại

![Tab 2D trên điện thoại](/content/img/huong-dan/09-dien-thoai-2d.webp)

1. **Hàng tab**: giống trên máy tính.
2. **Nhóm điều chỉnh đã gập**: bấm tiêu đề nhóm để mở.
3. **Bản đồ 2D / Hình 3D**: hai thẻ để chuyển qua lại giữa bản đồ và hình 3D.
4. **Ô kết quả**: nằm dưới bản đồ.

![Tab 3D trên điện thoại](/content/img/huong-dan/10-dien-thoai-3d.webp)

1. **Kịch bản tuần 2**: bốn nút chọn kịch bản.
2. **Nhóm điều chỉnh đã gập**: bấm để mở.
3. **Hình 3D và các nút xem**: **Từ trên**, **Từ bên**, **Nghiêng**.

## Khi trang báo trạng thái

- **MATLAB đang khởi động**: lần đầu mất khoảng 20 giây. Chờ, các thanh trượt sẽ dùng được.
- **Đang tính**: máy chủ đang chạy lần của bạn. Chỉnh tiếp cũng được, trang giữ lần cuối.
- **Bị thay bởi yêu cầu mới**: bạn chỉnh tiếp khi lần cũ chưa xong. Không cần làm gì, kết quả mới sẽ hiện.
- **3D đang chờ**: việc 3D xếp sau việc đang chạy. Chờ.
- **Thiếu MATLAB hoặc thiếu file**: các nút chỉnh bị khóa, hoặc tab KITTI nói rõ thiếu gì. Chọn ví dụ lưu sẵn ở tab 2D và 3D.
- **Quá nhiều yêu cầu, hoặc máy chủ bận** (chế độ công khai): bạn gửi quá nhanh hoặc nhiều người cùng dùng. Chờ vài giây rồi thử lại.
- **Đăng nhập tạm đóng** (chế độ công khai): quá nhiều lần nhập sai mật khẩu. Chờ hết thời gian trang báo.
- **Phiên đã hết** (chế độ công khai): đã lâu không dùng. Đăng nhập lại, trang đưa bạn về chỗ cũ.

## Câu hỏi hay gặp

**Vì sao các thanh trượt bị khóa?** Máy không chạy được MATLAB. Chọn một ví dụ lưu sẵn ở đầu bảng điều chỉnh.

**Muốn gửi kết quả cho bạn?** Bấm **Chép đường dẫn**. Bạn bè cần MATLAB mới tính lại đúng đường của bạn.

**Vì sao số của tab 2D và 3D khác nhau?** Hai tab dùng dữ liệu khác nhau, nên đừng so với nhau.

**Vì sao tab KITTI báo chưa dùng được?** Tab cần MATLAB và các file KITTI trong gói gtsam đã cài.

## Nguồn

- Mô tả từng thông số: [Chấm điểm](/documentation/cham-diem), [Khi cảm biến có lỗi](/documentation/khi-cam-bien-co-loi) và [Mở rộng 3D](/documentation/mo-rong-3d).
- Bộ dữ liệu KITTI: Geiger, Lenz, Stiller và Urtasun, 2013 (xem hộp nguồn trong tab **Dữ liệu thật (KITTI)**).
