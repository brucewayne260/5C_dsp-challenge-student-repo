# Phần mềm và dữ liệu của bên khác

Gói này kèm sẵn ba thư viện chạy trong trình duyệt, ở `web/static/vendor/`. Mỗi thư viện giữ nguyên thông báo bản quyền trong chính file của nó.

| Thư viện | Phiên bản | Giấy phép | Ở đâu |
|---|---|---|---|
| KaTeX (kèm 20 file phông chữ) | 0.19.1 | MIT | `web/static/vendor/katex/` (file `LICENSE` nằm cạnh) |
| marked | 12.0.2 | MIT | `web/static/vendor/marked.min.js` (thông báo ở đầu file) |
| Plotly.js | 2.35.2 | MIT | `web/static/vendor/plotly.min.js` (thông báo ở đầu file) |

Nội dung giấy phép MIT: được dùng, chép, sửa, phát hành lại, miễn là giữ thông báo bản quyền và nội dung giấy phép. KaTeX giữ trọn nội dung ở file `LICENSE` của nó. Với marked và Plotly, thông báo bản quyền và giấy phép nằm ở phần mở đầu của file.

## Không kèm trong gói này

| Thứ | Ghi chú |
|---|---|
| GTSAM | Thư viện nguồn mở; người dùng cài qua `environment.yml` và theo giấy phép của GTSAM |
| MATLAB và MATLAB Engine cho Python | Phần mềm có bản quyền của MathWorks; người dùng tự có giấy phép |
| Bộ dữ liệu KITTI | CC BY-NC-SA 3.0, phi thương mại, trích dẫn Geiger, Lenz, Stiller, Urtasun (2013). Dự án chỉ đọc các file đã nằm trong gói `gtsam` của máy, không chép và không tải số liệu. Các hình vẽ từ bản ghi này (`web/content/img/still/real-*.webp`, `web/content/img/guide/08-tab-real-data.webp`, `docs/img/user-guide/08-tab-real-data.png`) dùng cùng giấy phép CC BY-NC-SA 3.0 |

Các gói Python khác (numpy, scipy, matplotlib và những gói còn lại trong `environment.yml`) được cài từ nguồn của chúng, theo giấy phép riêng.
