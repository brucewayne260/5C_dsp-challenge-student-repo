# Hướng dẫn mở trang web INS/GPS (bản 2D)

## Mở trang web

1. Bấm đúp file `run_web.bat` ở thư mục gốc của kho.
2. Trình duyệt tự mở địa chỉ `http://127.0.0.1:8766`. Địa chỉ này chỉ dùng được trên máy của bạn.
3. Muốn tắt: đóng cửa sổ màu đen.

MATLAB khởi động ở phía sau, mất khoảng 20 giây. Trong lúc đó vẫn đọc được trang web và xem lần chạy đã lưu sẵn.

## Cài đặt lần đầu

Cần Miniforge (hoặc Anaconda). Mở cửa sổ lệnh của nó và gõ:

```
conda create -n ins_gps python=3.12 numpy scipy matplotlib
conda activate ins_gps
pip install "C:\Program Files\MATLAB\R2025a\extern\engines\python"
```

Dòng cuối chỉ cần khi máy có MATLAB R2025a. Nó cài MATLAB Engine, thư viện cho phép Python gọi MATLAB.

## Máy không có MATLAB

Trang web vẫn mở được. Bạn xem được lần chạy đã lưu sẵn (thư mục `web/sample`) và tải các file của nó. Bạn không chạy được dữ liệu mới.

Muốn mở mà không khởi động MATLAB:

```
python web\server.py --no-matlab --open
```

## Chạy với dữ liệu của bạn

Cần hai file `imu.csv` (cột `t,ax,ay,gyro`) và `gps.csv` (cột `t,x,y`). Có thêm `ground_truth.csv` (cột `t,x,y,vx,vy,theta,omega`) thì trang web chấm điểm được. File `metadata.json` cho biết độ nhiễu; thiếu thì dùng giá trị mặc định, và trang web tạo một file `metadata.json` ghi lại các giá trị đã dùng. Số thập phân dùng dấu chấm.

## Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| "Khong tim thay moi truong Python" | Làm phần "Cài đặt lần đầu" |
| "Cong 8766 dang ban" | Trang web đang chạy sẵn: cứ dùng trang đó. Nếu chương trình khác chiếm cổng, đặt biến `INSGPS_WEB_PORT` thành số khác rồi chạy lại |
| "Không khởi động được MATLAB" | Kiểm tra MATLAB mở được bình thường, còn bản quyền, và đã cài MATLAB Engine |
| "MATLAB khởi động quá lâu" | Chờ thêm một chút rồi bấm chạy lại |
| "Lần chạy này không còn nữa" | Trang web chỉ giữ 6 lần chạy gần nhất: chạy lại |
| "MATLAB báo lỗi: File ..." | File bạn gửi sai định dạng. Đọc câu lỗi: nó chỉ ra file, cột hoặc dòng |
