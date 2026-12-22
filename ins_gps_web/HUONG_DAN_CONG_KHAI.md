# Mở web cho bạn bè qua Tailscale Funnel

Hướng dẫn này giúp bạn cho vài người bạn dùng thử web của nhóm qua internet, bằng một mật khẩu chung. Nhóm không bao giờ tự bật Funnel: chỉ bạn làm các bước dưới đây, trên máy của bạn.

## Cần biết trước

- **Funnel đang ở dạng thử nghiệm (beta)** và mặc định tắt. Tailscale có thể đổi cách nó chạy.
- Máy chủ của web chỉ nghe ở địa chỉ `127.0.0.1` (chỉ trên máy này). Chính chương trình Tailscale trên máy bạn nhận kết nối từ ngoài rồi chuyển vào cổng 8767. Web bình thường vẫn ở cổng 8766, không có mật khẩu, và không được mở ra ngoài.
- Bạn bè chạy tính toán trên MATLAB của bạn (thanh trượt, chạy dữ liệu, 3D, dữ liệu thật). **Giấy phép MATLAB là việc bạn tự chịu trách nhiệm**; nhóm không xác nhận được giấy phép của bạn có cho phép điều này. Nếu không chắc, bắt đầu với chế độ không MATLAB (xem bước 3).

## Bước 1. Kiểm tra phiên bản Tailscale

Mở cửa sổ lệnh và gõ:

```
tailscale version
```

Số phiên bản phải từ **1.98.9** trở lên (bản lỗi TS-2026-008 đã sửa từ số này; đây là mức tối thiểu cho thông báo đó, không phải lời hứa về các thông báo sau).

## Bước 2. Tạo file mật khẩu

1. Mở thư mục `%USERPROFILE%\.insgps\` (tạo nếu chưa có). Thư mục này nằm ngoài dự án.
2. Tạo file `mat_khau.txt`. Dòng đầu tiên là mật khẩu: **từ 12 đến 256 ký tự**, không dùng ở nơi khác. Không đặt file này trong thư mục dự án; máy chủ sẽ từ chối khởi động nếu làm vậy.
3. Chương trình không bao giờ in mật khẩu ra màn hình, ghi vào nhật ký hay gửi đi.

Nếu thiếu file, mật khẩu quá ngắn hoặc có cả file lẫn biến môi trường `INSGPS_PASSWORD`, máy chủ công khai không chạy và nói rõ lý do. Nó không bao giờ tự chuyển sang chế độ không mật khẩu.

## Bước 3. Khởi động web công khai

Chạy file `CHAY_WEB.bat cong-khai` ở thư mục gốc của dự án. Bạn sẽ thấy: địa chỉ công khai (tên của máy), cổng 8767, dòng cho biết đã đọc mật khẩu (không nói là mật khẩu gì), và lệnh Funnel ở bước 5.

Muốn chỉ cho xem các ví dụ lưu sẵn, không dùng MATLAB:

```
CHAY_WEB.bat cong-khai khong-matlab
```

Cửa sổ này phải mở suốt thời gian chia sẻ. Mỗi lần khóa đăng nhập (xem phần dưới) cũng được in ở đây, không kèm mật khẩu đã thử.

## Bước 4. Tự kiểm tra trên máy

Trong một cửa sổ lệnh khác, ở thư mục gốc của dự án, chạy đúng dòng "Kiem tra noi bo" mà cửa sổ ở bước 3 đã in ra (dòng đó có sẵn đúng Python của môi trường `ins_gps`). Nếu đã gõ `conda activate ins_gps`, dạng ngắn là:

```
python web\tools\kiem_tra_cong_khai.py
```

Chạy `python` trần khi chưa kích hoạt môi trường thường là Python khác, không có đủ thư viện.

Bài kiểm tra này chỉ gửi yêu cầu tới `127.0.0.1`, không dùng mật khẩu và không thử mật khẩu sai. Nó xem trang, file tĩnh và các API có đóng lại khi chưa đăng nhập không, các tiêu đề bảo mật, và cổng 8767 có đúng là máy chủ của nhóm không. Phải thấy **PASS**; nếu không, đọc lý do tiếng Việt và đừng sang bước 5.

## Bước 5. Bật Funnel (do bạn làm, không phải nhóm)

Chỉ sau khi bước 4 báo PASS. Trong cửa sổ lệnh **riêng**:

```
tailscale funnel 8767
```

Lần đầu, một trang web mở ra để bạn đồng ý dùng Funnel. Chép tên hiển thị (dạng `tên-máy.tên-mạng.ts.net`) vào file `%USERPROFILE%\.insgps\ten_cong_khai.txt` nếu `CHAY_WEB.bat cong-khai` chưa tự tìm ra; rồi khởi động lại web công khai.

Chạy ở cửa sổ phía trước như trên, không dùng `--bg`: dạng `--bg` tự bật lại sau mỗi lần khởi động máy, dễ quên là đang mở.

## Bước 6. Thử từ điện thoại bằng dữ liệu di động

Tắt Wi-Fi trên điện thoại rồi mở địa chỉ công khai. Phải thấy trang đăng nhập; thử một mật khẩu sai (phải báo sai), rồi mật khẩu đúng (vào được web). **Đây là phép thử thật duy nhất** cho cách Funnel chuyển tiếp yêu cầu tới máy bạn. Nếu không vào được, nhóm không nới lỏng luật nào: hãy báo cho người điều phối.

## Gửi cho bạn bè

Gửi **địa chỉ và mật khẩu bằng hai kênh khác nhau** (ví dụ địa chỉ qua tin nhắn, mật khẩu nói trực tiếp hoặc gọi điện).

## Bạn bè làm được gì, không làm được gì

- Làm được: đọc Documentation, chạy Quickstart, dùng trang Mô phỏng (2D, 3D, dữ liệu thật), tải kết quả ước lượng của chính họ.
- Không làm được: xem hay dừng việc của người khác, dùng web khi chưa đăng nhập, tải số liệu KITTI.
- Giới hạn tính **theo từng phiên trình duyệt**, không theo từng người: một người mở hai trình duyệt là hai phiên. Mỗi phiên một việc MATLAB chạy và một việc chờ; tối đa 30 phiên; tệp tải lên tối đa 5 MB (600 giây, 60 000 dòng IMU). Khi máy chủ bận, trang báo "đang bận" và giữ nguyên thiết lập của người đọc.
- Phiên hết hạn sau 2 giờ không dùng hoặc 12 giờ kể từ lúc đăng nhập. Khởi động lại máy chủ làm mọi phiên mất.

## Cái giá của khóa đăng nhập

Sai mật khẩu 5 lần trong 10 phút thì đăng nhập đóng 15 phút cho **mọi người**; mỗi lần khóa tiếp theo dài gấp đôi, tối đa 2 giờ. Người đã đăng nhập vẫn dùng bình thường. Vì vậy một người lạ có thể làm bạn bè chưa đăng nhập phải chờ, nhưng không vào được. Khởi động lại máy chủ sẽ mở đăng nhập lại.

## Điều người ngoài và người có mật khẩu thấy

Người lạ chỉ thấy tên máy và trang đăng nhập. Người có mật khẩu thấy cả mã nguồn trong trang Documentation, các trang giải thích và ví dụ. Số liệu KITTI không bao giờ được cho xem hay tải.

## Dừng chia sẻ

1. Trong cửa sổ Funnel bấm `Ctrl+C`.
2. Kiểm tra:

```
tailscale funnel status
```

Phải không còn dòng nào. Nếu còn, chạy `tailscale funnel reset`. **Cẩn thận:** lệnh này xóa mọi mục Funnel và Serve của máy này, kể cả những cái không phải của dự án.
3. Đóng cửa sổ web công khai.

## Nếu Funnel không dùng được

Cloudflare Tunnel là một cách khác có thể thay thế. Nhóm chỉ nêu tên, chưa kiểm tra và không đưa các bước vào hướng dẫn này.

Không có file, lệnh hay bài kiểm tra nào của nhóm tự chạy `funnel`, `serve` hay `reset`.
