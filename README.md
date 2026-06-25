# OCOP Digital Passport Demo

Dự án Demo Hộ chiếu số OCOP (OCOP Digital Passport) mô phỏng lại các cơ chế kỹ thuật và luồng nghiệp vụ kinh doanh được trình bày trong báo cáo đồ án tốt nghiệp.

## Công nghệ sử dụng
- **React 19 + TypeScript**: Xây dựng giao diện ứng dụng.
- **Vite**: Build tool siêu tốc cho Frontend.
- **Tailwind-like CSS**: Viết CSS thuần nhưng theo phong cách utility-class tại `index.css`.
- **Lucide-react**: Thư viện icon.

## Các chức năng chính được mô phỏng
1. **Merkle Tree**: Mô phỏng tính toán gốc Merkle (Merkle Root) từ dữ liệu nhật ký canh tác của nông dân sử dụng SHA-256 (theo thiết kế ở Chương 3).
2. **Blockchain & Smart Contract (State Machine)**: Trạng thái của một lô hàng đi qua các giai đoạn: `MINTED` -> `CERTIFIED` -> `IMPORTED`. Logic kiểm tra khoảng thời gian cách ly thuốc trừ sâu (PHI - Pre-Harvest Interval) được tự động kiểm tra trên hợp đồng thông minh.
3. **Decentralized Identity (DID) & W3C VC**: 
   - Mô phỏng cấp phát cặp khóa ECDSA P-256 nội bộ trong trình duyệt bằng Web Crypto API.
   - Nông dân, HTX, Lab và Hải quan có thể dùng khóa riêng để ký dữ liệu.
4. **IPFS Storage**: Mô phỏng đẩy dữ liệu lên lưu trữ phân tán và trả về một chuỗi Content Identifier (CID).
5. **Xác minh không cần niềm tin (Zero-Trust Verification)**: Hải quan hoặc người dùng quét mã truy xuất, tải lại dữ liệu IPFS và tự tính toán lại cây Merkle tại thiết bị để đối chiếu với Merkle Root lấy từ Blockchain.

## Kiến trúc hệ thống (On-chain vs Off-chain)

Hệ thống được thiết kế theo đúng tư tưởng Web3 Traceability (tương tự **Agridential**), trong đó tách bạch rõ ràng giữa hai lớp **On-chain** và **Off-chain**:

### 1. Lớp On-chain (Blockchain / Smart Contract)
Lớp này đóng vai trò là "Trust Layer" (Lớp tin cậy).
- **Mã nguồn (Solidity)**: Đã được bổ sung tại thư mục `contracts/OCOP_Passport.sol`. Đây là mã nguồn thực tế của Hợp đồng thông minh (Smart Contract) có thể được triển khai lên mạng Polygon PoS.
- **Chức năng**:
  - Ghi nhận trạng thái lô hàng (`CREATED`, `VERIFIED`, `MINTED`, v.v.).
  - Lưu trữ **Merkle Root** (32 byte) để đảm bảo không ai có thể can thiệp dữ liệu Off-chain mà không bị phát hiện.
  - Quản lý phân quyền bằng `AccessControl` (Chỉ HTX được ký duyệt, chỉ Lab được cấp OCOP).
  - Đúc Hộ chiếu số dưới dạng **NFT (ERC-721)**.

### 2. Lớp Off-chain (Web App, Backend & IPFS)
Lớp này xử lý giao diện người dùng và lưu trữ dữ liệu dung lượng lớn (ảnh, file PDF, nhật ký chi tiết) nhằm tiết kiệm chi phí Gas.
- **Ứng dụng Web (React/Vite)**: Thư mục `src/`, đây là Giao diện (Dapp) cho người dùng cuối (Nông dân thao tác, Hải quan truy xuất).
- **Lưu trữ IPFS**: Lưu toàn bộ JSON chứa thông tin các lần xịt thuốc/bón phân và ảnh chụp. Sau khi lưu, IPFS trả về một chuỗi băm (CID) để Smart Contract giữ On-chain.
- Trong giao diện demo, phần `services/blockchain.ts` chính là một trình giả lập kết nối RPC để tương tác với mạng lưới Polygon (thay thế cho việc gọi thẳng ethers.js vào testnet để dễ demo).

## Hướng dẫn cài đặt và chạy

### Yêu cầu tiên quyết
- Đảm bảo máy tính đã cài đặt **Node.js** (phiên bản 18+).

### Các bước chạy
1. Mở Terminal (Command Prompt / PowerShell / Git Bash).
2. Di chuyển vào thư mục demo:
   ```bash
   cd d:\Do_an_tot_nghiep\demo
   ```
3. Cài đặt các gói phụ thuộc (nếu chưa cài):
   ```bash
   npm install
   ```
4. Chạy môi trường phát triển (Development Server):
   ```bash
   npm run dev
   ```
5. Mở trình duyệt và truy cập vào đường dẫn: `http://localhost:5173/` (Vite sẽ hiển thị cổng này trên terminal).

### Luồng kiểm thử (Test Flow)
1. **Tổng quan**: Bấm "Làm mới" nếu muốn xoá sạch dữ liệu cũ. Xem Ledger (cuốn sổ cái) và Mempool.
2. **Tab 1. Nông dân**: Nhập thông tin lô, thêm các hoạt động bón phân/phun thuốc. Nhấn "Tính Merkle Root & Ký IPFS".
3. **Tab 2. HTX**: HTX kiểm tra dữ liệu Nông dân đẩy lên, nhấn "Ký & Đẩy lệnh Mint" vào Mempool.
4. **Tab Tổng quan**: Bấm "Mine Block" để hệ thống giả lập việc đóng Block trên Blockchain.
5. **Tab 3. Lab**: Chọn lô hàng vừa được Mint, đánh giá số sao (OCOP) và nhấn "Ký VC & Xác nhận Lab". Tiếp tục quay lại "Tổng quan" để Mine Block lần nữa.
6. **Tab 4. Hải quan**: Nhập ID của lô hàng (ví dụ `B2026-TH09`) và nhấn "Truy xuất". Tại đây hệ thống sẽ chứng minh tự động tính toàn vẹn của dữ liệu bằng Merkle Tree. Cuối cùng, Hải quan nhấn "Thông quan nhập khẩu". Nhớ quay lại Tổng quan và Mine Block để ghi nhận lịch sử.

## Tùy biến CSS & Thư viện
Toàn bộ logic giao diện, CSS và các file nghiệp vụ nằm trong thư mục `src`.
- `src/App.tsx`: Chứa toàn bộ giao diện điều phối.
- `src/index.css`: Giao diện hệ thống màu sắc "glassmorphism".
- `src/services/`: Nơi chứa logic băm (Merkle, SHA256), Blockchain State, Sinh khóa DID, và IPFS mock.
