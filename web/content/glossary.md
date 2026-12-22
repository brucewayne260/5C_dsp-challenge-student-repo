## Tổng quan

### Quỹ đạo (trajectory) {#quy-dao .co-ban}
Đường đi của xe theo thời gian: ở mỗi lúc xe ở đâu, đi nhanh thế nào và quay về hướng nào.
**Trong dự án:** xe hoặc máy bay không người lái chạy trên mặt phẳng, chỉ có hai chiều x và y.

### UAV (máy bay không người lái) {#uav .co-ban}
Máy bay không có người ngồi bên trong. Drone nhỏ có bốn cánh quạt là một loại UAV.
**Trong dự án:** đề bài nói về xe tự hành hoặc UAV. Phần hiện tại coi nó chuyển động trên mặt phẳng.

### Ước lượng (estimation) {#uoc-luong .co-ban}
Đoán giá trị của thứ không đo được trực tiếp, từ những số đo có sai số. Kết quả luôn còn sai một ít, nên phải hỏi thêm: sai bao nhiêu?
**Trong dự án:** cần ước lượng đường đi của xe từ số đo của IMU và GPS.
**Xem thêm:** [RMSE](thuat-ngu:rmse)

### Kết hợp cảm biến (sensor fusion) {#ket-hop-cam-bien .co-ban}
Dùng nhiều cảm biến cùng lúc để cái này bù chỗ yếu của cái kia.
**Trong dự án:** IMU đo dày và mượt, GPS không bị trôi. Gộp lại thì được đường đi sát thật hơn từng cái.
**Xem thêm:** [Trôi](thuat-ngu:troi)

### Đường thật (ground truth) {#duong-that .co-ban}
Đường xe đã đi thật, không có sai số. Ngoài đời rất khó biết, còn trong mô phỏng thì ta tự tạo ra nên biết chính xác.
**Trong dự án:** nằm trong file `ground_truth.csv`. Chỉ dùng để chấm điểm, thuật toán không được đọc.

### Mô phỏng (simulation) {#mo-phong .co-ban}
Dùng máy tính tạo ra một tình huống giống thật để thử thuật toán.
**Trong dự án:** đường đi, số đo IMU và số đo GPS đều do MATLAB tạo ra.

### Trạng thái (state) {#trang-thai .co-ban}
Những con số đủ để mô tả xe tại một thời điểm: hướng, vận tốc và vị trí.

### CSV (comma separated values) {#csv .co-ban}
File chữ, mỗi dòng là một hàng số, các ô cách nhau bằng dấu phẩy. Mở được bằng Excel hay trình soạn chữ.
**Trong dự án:** dữ liệu cảm biến và kết quả đều lưu ở dạng này.

### Mã giả (pseudocode) {#ma-gia .co-ban}
Cách viết các bước của thuật toán gần giống mã lập trình nhưng dành cho người đọc, không chạy được trên máy. Dự án viết theo [kiểu Gaddis trên Wikiversity](https://en.wikiversity.org/wiki/Pseudocode), chú thích tiếng Việt đặt sau dấu `//`.

## Cảm biến

### Cảm biến (sensor) {#cam-bien .co-ban}
Thiết bị đo một đại lượng vật lý và cho ra con số. Số đo nào cũng có sai số.

### IMU (Inertial Measurement Unit) {#imu .co-ban}
Cụm cảm biến gắn trên xe, tự đo chuyển động của xe mà không cần tín hiệu từ bên ngoài. Gồm gia tốc kế và con quay.
**Trong dự án:** đo 50 lần mỗi giây, gồm `ax`, `ay` và `gyro`, lưu ở `imu.csv`.
**Xem thêm:** [Gia tốc kế](thuat-ngu:gia-toc-ke), [Con quay](thuat-ngu:con-quay)

### Gia tốc kế (accelerometer) {#gia-toc-ke .co-ban}
Bộ phận đo gia tốc, tức là vận tốc đang thay đổi nhanh thế nào, đơn vị m/s².
**Trong dự án:** đo `ax` (hướng trước xe) và `ay` (sang trái).

### Con quay (gyroscope) {#con-quay .co-ban}
Bộ phận đo xe đang quay nhanh thế nào, đơn vị rad/s (radian mỗi giây).
**Trong dự án:** cột `gyro` trong `imu.csv`.

### GPS (Global Positioning System) {#gps .co-ban}
Hệ thống định vị bằng vệ tinh, cho biết xe đang ở đâu. Không bị trôi theo thời gian, nhưng mỗi lần đo lệch vài mét.
**Trong dự án:** đo 2 lần mỗi giây, gồm `x` và `y`, lưu ở `gps.csv`.

### Trục xe (vehicle axes) {#truc-xe .co-ban}
Hai hướng gắn liền với xe: x chỉ về phía trước, y chỉ sang trái. Xe quay thì hai trục quay theo.
**Trong dự án:** IMU đo `ax`, `ay` theo trục xe.
**Xem thêm:** [Trục bản đồ](thuat-ngu:truc-ban-do)

### Trục bản đồ (map axes) {#truc-ban-do .co-ban}
Hai hướng cố định trên bản đồ: x chỉ về phía Đông, y chỉ về phía Bắc, đơn vị mét.
**Trong dự án:** vị trí và vận tốc của xe được tính theo trục bản đồ.

### Góc hướng (heading) {#goc-huong .co-ban}
Góc cho biết đầu xe đang chỉ về đâu. Ký hiệu θ (đọc là theta).
**Trong dự án:** đo bằng radian, ngược chiều kim đồng hồ tính từ trục x của bản đồ.

## Tín hiệu và nhiễu

### Lấy mẫu (sampling) {#lay-mau .co-ban}
Đo một đại lượng vào những thời điểm cách đều nhau, mỗi lần được một số, gọi là một mẫu.
**Trong dự án:** IMU lấy 50 mẫu mỗi giây, GPS lấy 2 mẫu mỗi giây.

### Tần số lấy mẫu (sampling rate) {#tan-so-lay-mau .co-ban}
Số lần đo trong một giây, đơn vị Hz. 50 Hz nghĩa là cứ 0.02 giây đo một lần.
**Trong dự án:** IMU 50 Hz, GPS 2 Hz.

### Tần số Nyquist (Nyquist frequency) {#nyquist .trung-cap}
Một nửa tần số lấy mẫu. Dao động nhanh hơn mức này sẽ bị nhìn nhầm thành dao động chậm.
**Trong dự án:** IMU lấy mẫu 50 Hz nên tần số Nyquist là 25 Hz. Tần số cắt của bộ lọc phải nhỏ hơn mức này.

### Nhiễu (noise) {#nhieu .co-ban}
Phần sai ngẫu nhiên trong số đo: mỗi lần một khác, lúc cao hơn, lúc thấp hơn giá trị thật.
**Xem thêm:** [Nhiễu trắng](thuat-ngu:nhieu-trang)

### Nhiễu trắng (white noise) {#nhieu-trang .co-ban}
Loại nhiễu mà sai số của lần đo này không liên quan gì tới lần đo trước. Trong dự án, sai số còn theo phân bố hình chuông (Gauss) quanh số 0.
**Trong dự án:** bản cơ bản chỉ dùng nhiễu trắng cho gia tốc kế, con quay và GPS.

### Độ lệch chuẩn (standard deviation) {#do-lech-chuan .co-ban}
Con số cho biết nhiễu thường lệch bao xa, ký hiệu σ (đọc là sigma). Với nhiễu hình chuông, khoảng 68 phần trăm số lần đo nằm trong phạm vi một σ.
**Trong dự án:** mỗi cảm biến có một σ, ghi trong `metadata.json`.

### Mật độ nhiễu (noise density) {#mat-do-nhieu .nang-cao}
Cách các tờ thông số cảm biến ghi độ nhiễu, không phụ thuộc tần số lấy mẫu. Độ lệch chuẩn của mỗi mẫu bằng mật độ nhiễu nhân căn bậc hai của tần số lấy mẫu.
**Trong dự án:** lấy theo tờ thông số [MPU-6050](https://alliance.seas.upenn.edu/~medesign/wiki/uploads/Guides/MPU6050_datasheet.pdf): 400 µg/√Hz cho gia tốc kế, 0.005 °/s/√Hz cho con quay. Công thức đổi theo [Kalibr](https://github.com/ethz-asl/kalibr/wiki/IMU-Noise-Model).

### CEP (Circular Error Probable) {#cep .trung-cap}
Bán kính của vòng tròn chứa một nửa số lần đo vị trí. CEP càng nhỏ thì GPS càng chính xác.
**Trong dự án:** CEP 2.5 m theo [u-blox NEO-M8](https://cdn.shopify.com/s/files/1/1560/1473/files/NEO-M8_ProductSummary_UBX-16000345.pdf), đổi ra σ khoảng 2.12 m cho mỗi trục.

### Seed (hạt giống ngẫu nhiên) {#seed .trung-cap}
Con số dùng để khởi động bộ tạo số ngẫu nhiên. Cùng seed thì ra đúng cùng một bộ nhiễu, nhờ vậy chạy lại được.
**Trong dự án:** đổi seed ở trang [Quickstart](/quickstart) để có một lần đo khác.

### Phân bố Gauss (Gaussian distribution) {#phan-bo-gauss .trung-cap}
Phân bố hình chuông: lệch ít thì hay gặp, lệch nhiều thì hiếm.

### Phân bố Rayleigh {#rayleigh .nang-cao}
Phân bố của khoảng cách tới tâm khi hai trục cùng bị nhiễu Gauss như nhau.

### Phương sai (variance) {#phuong-sai .trung-cap}
Trung bình của bình phương độ lệch so với giá trị trung bình. Nó bằng bình phương của độ lệch chuẩn.
**Xem thêm:** [Độ lệch chuẩn](thuat-ngu:do-lech-chuan)

### Phổ (spectrum) {#pho .trung-cap}
Cách xem một tín hiệu theo tần số: mỗi tần số góp bao nhiêu vào tín hiệu. Rung nhanh nằm ở tần số cao, chuyển động của xe nằm ở tần số thấp.

### Mật độ phổ công suất (power spectral density) {#mat-do-pho-cong-suat .nang-cao}
Công suất của tín hiệu chia theo từng hertz. Đơn vị là bình phương đơn vị của tín hiệu trên hertz, ví dụ (m/s²)²/Hz. Nhiễu trắng có mật độ như nhau ở mọi tần số nên đường phổ nằm ngang.

## Lọc nhiễu

### Bộ lọc thông thấp (low-pass filter) {#loc-thong-thap .trung-cap}
Bộ lọc giữ lại thay đổi chậm và làm yếu thay đổi nhanh. Chuyển động của xe thường chậm, còn nhiễu trắng có cả phần rất nhanh.
**Trong dự án:** dùng để làm sạch `ax`, `ay`, `gyro` trước khi tính.
**Xem thêm:** [Tần số cắt](thuat-ngu:tan-so-cat)

### Tần số cắt (cutoff frequency) {#tan-so-cat .trung-cap}
Ranh giới của bộ lọc: thay đổi chậm hơn mức này được giữ, nhanh hơn thì bị làm yếu.
**Trong dự án:** Quickstart bắt đầu với 5 Hz và cho chọn từ 1 đến 20 Hz.

### Trung bình trượt (moving average) {#trung-binh-truot .trung-cap}
Bộ lọc đơn giản nhất: mỗi giá trị mới là trung bình của vài mẫu nằm gần nhau.
**Trong dự án:** một trong ba loại bộ lọc để chọn.

### FIR (Finite Impulse Response) {#fir .nang-cao}
Bộ lọc số chỉ dùng các mẫu đầu vào, mỗi mẫu nhân một hệ số rồi cộng lại.
**Trong dự án:** bộ lọc FIR thông thấp thiết kế bằng phương pháp cửa sổ.

### IIR (Infinite Impulse Response) {#iir .nang-cao}
Bộ lọc số dùng cả đầu vào lẫn các kết quả đã tính trước đó. Cần ít hệ số hơn FIR để lọc mạnh như nhau.
**Xem thêm:** [Butterworth](thuat-ngu:butterworth)

### Butterworth {#butterworth .nang-cao}
Một kiểu bộ lọc có đáp ứng phẳng ở vùng tần số được giữ, không nhấp nhô.
**Trong dự án:** là bộ lọc IIR, được chọn sẵn trong Quickstart.

### Độ trễ (delay) {#do-tre .trung-cap}
Bộ lọc làm tín hiệu ra chậm hơn tín hiệu vào một chút. Lọc càng mạnh thì thường trễ càng nhiều.

### Hàm sinc {#ham-sinc .nang-cao}
Hàm $\sin(\pi x) / (\pi x)$. Đây là hình dạng hệ số của bộ lọc thông thấp lý tưởng.

### Cửa sổ Hamming (Hamming window) {#cua-so-hamming .nang-cao}
Dãy trọng số trơn hình chuông, nhân vào hệ số bộ lọc để hai đầu bị cắt không gây gợn sóng.

### Đáp ứng tần số (frequency response) {#dap-ung-tan-so .nang-cao}
Cho biết bộ lọc giữ lại bao nhiêu phần ở mỗi tần số.

## Tính đường đi

### Tích phân (integration) {#tich-phan .trung-cap}
Cộng dồn một đại lượng theo thời gian. Cộng dồn gia tốc ra vận tốc, cộng dồn vận tốc ra vị trí.
**Trong dự án:** đường “Chỉ dùng IMU” được tính bằng cách này.

### Trôi (drift) {#troi .co-ban}
Sai số lớn dần theo thời gian khi cứ cộng dồn các số đo có nhiễu.
**Trong dự án:** đường chỉ dùng IMU càng về sau càng có thể rời xa đường thật.

### Gộp số đo IMU (preintegration) {#gop-imu .nang-cao}
Cộng nhiều mẫu IMU liền nhau thành một số đo duy nhất: xe đã quay bao nhiêu, vận tốc đổi bao nhiêu và đi được bao xa.
**Trong dự án:** giữa hai lần có GPS có 25 bước IMU, mỗi bước 0.02 giây. File `preintegrate_2d.m` làm việc này, theo [Forster 2017](https://arxiv.org/pdf/1512.02363).

### Trạng thái ban đầu (initial state) {#trang-thai-ban-dau .trung-cap}
Vị trí, vận tốc và hướng của xe ở thời điểm đầu tiên. Thuật toán phải đoán được mấy số này để bắt đầu.
**Trong dự án:** đoán từ vài điểm GPS đầu, không lấy từ đường thật.

### Đạo hàm (derivative) {#dao-ham .trung-cap}
Tốc độ thay đổi của một đại lượng tại một thời điểm.

### Ma trận quay (rotation matrix) {#ma-tran-quay .trung-cap}
Bảng số dùng để xoay một mũi tên đi một góc.

## Factor graph và bộ giải

### Factor graph (đồ thị nhân tố) {#factor-graph .trung-cap}
Cách vẽ bài toán thành các chấm và dây. Chấm là thứ cần tìm, dây là điều ta biết từ số đo.
**Trong dự án:** mỗi lần có GPS là một chấm. Dây IMU nối hai chấm liền nhau, dây GPS kéo chấm về điểm đo.

### Chấm (node) {#cham .co-ban}
Trạng thái của xe tại một thời điểm có GPS: hướng, vận tốc và vị trí. Đây là các ẩn số cần tìm.

### Ràng buộc (factor) {#rang-buoc .trung-cap}
Một sợi dây trong factor graph: nó nói hai chấm nên cách nhau thế nào, hoặc một chấm nên nằm ở đâu.
**Xem thêm:** [Độ lệch](thuat-ngu:do-lech)

### Độ lệch (residual) {#do-lech .trung-cap}
Phần chênh giữa điều số đo nói và điều các chấm đang đoán. Độ lệch bằng 0 nghĩa là khớp hoàn toàn.

### Trọng số (weight) {#trong-so .trung-cap}
Mức độ tin một số đo. Số đo ít nhiễu được trọng số lớn, số đo nhiều nhiễu được trọng số nhỏ.
**Trong dự án:** trọng số tính từ độ lệch chuẩn của từng cảm biến.

### Hiệp phương sai (covariance) {#hiep-phuong-sai .nang-cao}
Bảng số cho biết mỗi đại lượng không chắc chắn bao nhiêu, và các sai số có đi cùng nhau hay không.
**Trong dự án:** mỗi dây IMU có một bảng 5 × 5.

### Bình phương tối thiểu (least squares) {#binh-phuong-toi-thieu .trung-cap}
Tìm các ẩn số sao cho tổng bình phương các độ lệch (đã nhân trọng số) nhỏ nhất.
**Trong dự án:** đây là bài toán mà bộ giải phải giải.

### Gauss–Newton {#gauss-newton .nang-cao}
Cách giải bài toán bình phương tối thiểu không tuyến tính: coi gần đúng là đường thẳng, giải, sửa các chấm, rồi lặp lại.
**Trong dự án:** file `fuse_2d.m`, theo [Madsen 2004](https://www2.imm.dtu.dk/pubdb/edoc/imm3215.pdf).

### Levenberg–Marquardt {#levenberg-marquardt .nang-cao}
Gauss–Newton có thêm phanh: nếu một bước sửa làm kết quả tệ đi thì bước lại ngắn hơn.
**Trong dự án:** phương án dự phòng trong bộ giải.

### Hội tụ (convergence) {#hoi-tu .trung-cap}
Lúc bộ giải dừng được vì lượng sửa đã rất nhỏ.

### Phân tích Cholesky {#cholesky .nang-cao}
Cách tách một ma trận đối xứng thành $R^{\top} R$ để giải hệ phương trình nhanh.

### Elip sai số (error ellipse) {#elip .trung-cap}
Hình bầu dục cho biết vị trí không chắc chắn bao nhiêu theo từng hướng.

## Chấm điểm

### Sai số vị trí (position error) {#sai-so-vi-tri .co-ban}
Khoảng cách theo đường thẳng giữa vị trí ước lượng và vị trí thật, đơn vị mét.

### RMSE (Root Mean Square Error) {#rmse .trung-cap}
Lấy bình phương từng sai số, tính trung bình, rồi lấy căn. Những lần lệch xa bị phạt nặng hơn.
**Trong dự án:** con số chính để so sánh các cách làm, file `evaluate_2d.m`.
**Xem thêm:** [Sai số trung bình](thuat-ngu:sai-so-trung-binh)

### Sai số trung bình (mean error) {#sai-so-trung-binh .co-ban}
Trung bình cộng của các sai số vị trí. Luôn nhỏ hơn hoặc bằng RMSE.

## Phần mở rộng

### Độ lệch cố định (bias) {#bias .nang-cao}
Phần sai gần như không đổi: cảm biến luôn đo cao hơn hoặc thấp hơn một lượng. Lấy trung bình không khử được.
**Trong dự án:** không có trong baseline. Thử trên trang [Mô phỏng](/mo-phong): nhóm "Tình huống khó", phần "IMU bị lệch".

### Mất GPS (GPS outage) {#mat-gps .trung-cap}
Một khoảng thời gian không có số đo GPS, ví dụ khi đi trong hầm.
**Trong dự án:** không có trong baseline. Thử trên trang [Mô phỏng](/mo-phong): nhóm "Tình huống khó", phần "Mất GPS".

### GPS báo sai (outlier) {#outlier .trung-cap}
Một lần đo GPS lệch rất xa so với bình thường. Độ chính xác GPS kém đi khi ở gần nhà cửa, cầu và cây cối ([GPS.gov](https://archive.gps.gov/systems/gps/performance/accuracy/)).
**Trong dự án:** không có trong baseline. Thử trên trang [Mô phỏng](/mo-phong): nhóm "Tình huống khó", phần "GPS báo sai".

### Huber {#huber .nang-cao}
Cách giảm trọng số của những số đo có độ lệch quá lớn, để một điểm GPS sai khó kéo lệch cả đường. Số đo không bị đổi, chỉ sức kéo của nó yếu đi.
**Trong dự án:** không có trong baseline. Bật thử trên trang [Mô phỏng](/mo-phong): nhóm "Tình huống khó", cạnh phần "GPS báo sai".

### Lever arm (khoảng lệch ăng-ten) {#lever-arm .nang-cao}
Khoảng cách giữa ăng-ten GPS và IMU trên thân xe. Nếu bỏ qua, hai cảm biến như đang đo hai điểm khác nhau.
**Trong dự án:** chưa có trong bản cơ bản.

### Cửa sổ trượt (sliding window) {#cua-so-truot .nang-cao}
Chỉ giải lại các chấm gần đây nhất thay vì toàn bộ đường đi, để tính kịp khi xe đang chạy.
**Trong dự án:** chưa có trong bản cơ bản.

### IMU 3D {#imu-3d .nang-cao}
IMU đo đủ ba hướng: ba trục gia tốc và ba trục quay. Khi đó còn phải tính tới trọng lực.
**Trong dự án:** bản cơ bản chỉ làm trên mặt phẳng.

### Quaternion {#quaternion .nang-cao}
Cách ghi hướng của vật trong không gian ba chiều bằng bốn con số.
**Trong dự án:** bản 2D chỉ cần một góc θ nên không dùng.

### Bộ lọc Kalman (Kalman filter) {#kalman .nang-cao}
Cách ước lượng đi theo thời gian: mỗi khi có số đo mới thì cập nhật trạng thái hiện tại.

### Đường tham chiếu (reference path) {#duong-tham-chieu .trung-cap}
Đường đi mà ta dùng để chấm điểm khi không biết đường thật. Với dữ liệu thật đó là GPS chính xác của bản ghi, nên nó đóng vai đường thật nhưng không phải sự thật độc lập.
**Trong dự án:** tab "Dữ liệu thật (KITTI)" của trang [Mô phỏng](/mo-phong?view=real). Thuật toán không được xem đường này, chỉ dùng để tính sai số.

### KITTI {#kitti .trung-cap}
Bộ dữ liệu một chiếc ô tô chạy ngoài đường, có IMU và GPS, của Geiger, Lenz, Stiller và Urtasun ([bài báo](https://www.cvlibs.net/publications/Geiger2013IJRR.pdf), [trang của bộ dữ liệu](https://www.cvlibs.net/datasets/kitti/)). Giấy phép Creative Commons BY-NC-SA 3.0, chỉ dùng cho học thuật.
**Trong dự án:** web không chứa số liệu KITTI. Chương trình đọc một phần của nó từ gói GTSAM trên máy, nên số liệu không nằm trong dự án.
