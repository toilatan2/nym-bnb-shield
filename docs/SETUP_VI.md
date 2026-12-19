# Hướng dẫn chạy (dành cho bạn, không cần biết lập trình)

Thư mục này nằm ở `D:\LN\PythonScript\NymBNB`. Bạn chỉ cần **bấm đúp 4 file .bat theo thứ tự**.
Khi có lỗi, chụp màn hình cửa sổ đen gửi cho mình, mình sửa.

## Bước 0 - Kiểm tra Node.js
Máy bạn đã có Node 24 nên bước này thường bỏ qua được.

## Bước 1 - Bấm đúp `1_CAI_DAT.bat`
- Cài thư viện (vài phút), rồi tự kết nối thử vào mạng Nym (1-3 phút).
- Kết quả đúng sẽ có 3 dòng: **IP mà trang echo thấy KHÔNG phải IP nhà bạn**, **số block của BSC testnet**, và dòng `DOCTOR: everything works.`
- Nếu báo lỗi: chụp màn hình gửi mình. Đây là bước quan trọng nhất, vì từ đây mới biết mạng Nym chạy được trên máy bạn không.

## Bước 2 - Bấm đúp `2_TAO_VI.bat`
- Tạo ví **thử nghiệm** (chỉ dùng tiền ảo testnet, không có giá trị).
- Copy địa chỉ ví hiện ra (dạng `0x...`).
- Vào trang faucet của BSC testnet (tìm "BNB Smart Chain testnet faucet" trên trang bnbchain.org), dán địa chỉ, nhận tBNB miễn phí.
- **Không bao giờ** bỏ tiền thật vào ví này. Chương trình cũng từ chối chạy trên mạng thật.

## Bước 3 - Bấm đúp `4_GUI_GIAO_DICH.bat`
- Dán địa chỉ ví nhận bất kỳ (có thể dùng chính ví vừa tạo), Enter.
- Chương trình ký giao dịch trên máy bạn, gửi qua Nym, rồi chờ xác nhận. Kết quả có hash và link xem trên explorer.

## Bước 4 - Bấm đúp `3_BAO_CAO.bat`
- Đo đạc đầy đủ và tạo báo cáo (10-30 phút, cứ để chạy).
- Mở file `out\ROUTING_REPORT.html` bằng trình duyệt để xem báo cáo.
- Gửi mình file `out\routing-report.json` để mình kiểm tra số liệu và chỉnh sản phẩm cho điểm cao.

## Sau đó
Mình làm tiếp: video pitch, bài X, mô tả nộp bài. Bạn chỉ cần đăng ký HackQuest, đăng bài X và bấm nộp (xem `SUBMISSION.md`).
