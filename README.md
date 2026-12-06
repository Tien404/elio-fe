# ELIO Frontend

Vite · React · TypeScript · Tailwind CSS · React Router · npm.

Giao diện tiếng Anh cho ELIO, gồm không gian học tập của sinh viên, không gian giảng dạy
và chức năng quản trị theo vai trò.

## Chạy

Cài Node.js 22.18+ trong dòng 22 hoặc Node.js 24+ và npm theo `package.json`. Từ checkout sạch của repo frontend, chạy các lệnh sau ở thư mục chứa `package.json`:

```sh
npm ci
cp .env.example .env
npm run dev
```

Mở `http://localhost:5173`. Với API mode, chuẩn bị MySQL, migration, seed local và FastAPI ở `http://127.0.0.1:8000` theo README repo backend. Bật worker PDF local bằng FakeProvider để thử hai luồng import.

| Biến trong `.env`                        | Ý nghĩa                                                 |
| ---------------------------------------- | ------------------------------------------------------- |
| `API_PROXY_TARGET=http://127.0.0.1:8000` | Địa chỉ FastAPI; Vite chuyển các request `/api` đến đây |
| `VITE_DATA_SOURCE=api`                   | Dùng backend và database thật                           |
| `VITE_DATA_SOURCE=mock`                  | Dùng dữ liệu mẫu trong frontend, chạy độc lập           |

Với `api`, có thể đăng nhập `teacher@gmail.com` hoặc `student@gmail.com`, mật khẩu `12345678` sau khi chạy seed backend.
Mật khẩu mẫu chỉ dùng cho local. Để chạy mock độc lập, dùng `VITE_DATA_SOURCE=mock npm run dev` rồi đăng nhập bằng thông tin mẫu trên màn hình. Chế độ `api` không tự chuyển sang mock khi backend lỗi.

## Kiểm tra

```sh
npm run check
npm test
VITE_DATA_SOURCE=api npm run build
VITE_DATA_SOURCE=mock npm run build
```

## Các chức năng

- **Quản trị:** tài khoản, mật khẩu tạm, quyền tạo lớp, danh mục học phần, thông tin lớp và nhật ký audit.
- **Lớp học:** đội ngũ giảng dạy, thành viên, học liệu và thông báo. Lead quản lý co-instructor và chuyển vai trò lead.
- **Bài tập:** cấu hình bài cá nhân hoặc nhóm, cách lập nhóm và giới hạn thành viên; chọn tệp, tải lên, xác nhận nộp và xem lịch sử. Danh sách thành viên được cố định khi bài nhóm được xác nhận hoặc có quyết định chấm bài chưa nộp.
- **Import PDF bài tập:** ở màn Assignments của lớp, giảng viên có quyền ghi có thể tải PDF có lớp chữ (tối đa 10 MiB, 30 trang), duyệt trường được trích xuất và nhóm rồi lưu Draft. API mode cần bật worker PDF phía backend. Mock mode dùng preview mẫu và roster cục bộ để thử form độc lập.
- **Chấm điểm:** hàng chờ chấm, lưu draft, công bố và sửa điểm có lý do. Giảng viên xem điểm đang công bố cùng draft sửa đổi; sinh viên xem kết quả đã công bố. Điểm 0 được phân biệt với chưa có điểm và mã đặc biệt 11/12.
- **Quiz:** Question Bank, chọn và sắp xếp câu hỏi, phân bổ điểm, cấu hình số lượt làm và thời điểm công bố kết quả. Đáp án được lưu tuần tự; nộp bài chờ lần lưu đang gửi hoàn tất và reload khôi phục lượt làm hiện tại.
- **Import PDF quiz:** trong màn Quizzes của lớp, giảng viên có quyền ghi có thể duyệt, sửa hoặc bỏ từng câu, xác nhận tổng điểm và lưu Draft. API mode dùng worker PDF. Mock mode dùng bộ câu hỏi mẫu có đáp án thiếu. Publish dùng luồng quiz hiện có.
- **Kết quả và hoạt động:** gradebook, CSV dành cho giảng viên, inbox có đánh dấu đã đọc, calendar theo giờ Việt Nam và tiến độ M/N hoạt động bắt buộc. Dashboard tổng hợp lớp, hạn sắp tới, bài cần nộp và hàng chờ chấm theo vai trò.

## Task 6a — Production

`docker build --platform linux/amd64 --build-arg RELEASE_SHA="$(git rev-parse HEAD)" -t elio-frontend:local .` build Vite ở API mode và phục vụ `dist` bằng Caddy. Caddy chuyển tiếp `/api` và các route health/version tới service Compose `api:8000`. API và UI dùng cùng origin. `/frontend-version.txt` trả Git SHA của frontend. Cấu hình Compose chạy chung nằm trong thư mục `deploy` của repo backend.

Workflow GitHub Actions chạy check, test và build API/mock. Push lên `main` với CI đạt mới phát hành image GHCR. Deploy cần được bật bằng cấu hình production sau khi VM nhận đủ hai image đầu tiên.
