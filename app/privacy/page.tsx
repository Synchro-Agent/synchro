import type { Metadata } from "next";
import { LegalDoc } from "../../ui/legal/doc";

export const metadata: Metadata = { title: "Chính sách quyền riêng tư – Synchro" };

// Phải khớp với những gì máy chủ thật sự lưu: thêm loại dữ liệu mới thì thêm vào đây, và vào server/purge.ts nếu lưu ngoài bảng có cột user_id / owner.
export default function Privacy() {
  return (
    <LegalDoc title="Chính sách quyền riêng tư" updated="26/12/2026">
      <p>Trang này mô tả những dữ liệu Synchro (synchro.net.nz) lưu khi bạn dùng dịch vụ, lưu ở đâu, trong bao lâu, gửi cho ai và cách bạn kiểm soát chúng.</p>
      <h2>Dữ liệu lưu trên máy chủ của Synchro</h2>
      <ul>
        <li><b>Tài khoản:</b> email, tên, ảnh đại diện, hồ sơ bạn điền (họ tên, ngày sinh, nghề nghiệp), hướng dẫn tùy chỉnh. Mật khẩu chỉ được lưu dưới dạng băm (scrypt), không ai đọc được mật khẩu gốc. Giữ tới khi bạn xóa tài khoản.</li>
        <li><b>Đăng nhập bằng Google, GitHub hoặc Apple:</b> chúng tôi chỉ nhận email đã xác minh, tên và ảnh đại diện công khai. Không truy cập Gmail, Drive hay dữ liệu nào khác, trừ khi bạn tự kết nối GitHub cho Levitate.</li>
        <li><b>Xác minh hai bước:</b> khóa của ứng dụng tạo mã (được mã hóa) và mã băm của các mã dự phòng, nếu bạn bật. Xóa khi bạn tắt hoặc xóa tài khoản.</li>
        <li><b>Khóa đăng nhập (passkey):</b> khóa công khai, tên và lần dùng gần nhất. Khóa riêng nằm trên
          thiết bị của bạn. Xóa khi bạn gỡ khóa hoặc xóa tài khoản.</li>
        <li><b>Thiết bị đã ghép nối:</b> máy dùng Synchro Desktop và trình duyệt cài tiện ích Synchro: tên
          máy hoặc trình duyệt, phiên bản, lần kết nối gần nhất. Ngắt kết nối thì trình duyệt bị xóa khỏi
          máy chủ, máy tính không vào được nữa và chỉ còn dòng ghi nhận tới khi bạn xóa tài khoản.</li>
        <li><b>Phiên đăng nhập:</b> thời điểm đăng nhập, địa chỉ IP và loại trình duyệt, để bạn xem và đăng xuất các thiết bị trong Cài đặt → Tài khoản. Hết hạn sau 30 ngày không dùng.</li>
        <li><b>Lượt trả lời đang chạy và vừa xong:</b> tin nhắn, câu trả lời, các bước công cụ, để câu trả lời vẫn chạy khi bạn đóng trang. Tự xóa sau 7 ngày; lượt của đoạn chat ẩn danh xóa khoảng 10 phút sau khi xong.</li>
        <li><b>Phiên của ứng dụng AI bạn đã đăng nhập:</b> Claude Code, Codex, Antigravity, Grok chạy trên máy chủ bằng chính gói của bạn. Thông tin đăng nhập của các gói này (được mã hóa hoặc nằm trong thư mục riêng của tài khoản) giữ tới khi bạn đăng xuất gói hoặc xóa tài khoản. Lịch sử phiên do chúng ghi giữ tới khi bạn xóa đoạn chat đó, đăng xuất gói hoặc xóa tài khoản.</li>
        <li><b>Bộ não và bộ nhớ:</b> ghi chú được chắt lọc từ đoạn chat, ký ức, lịch sử hướng dẫn. Giữ tới khi bạn xóa hoặc tắt trong Cài đặt → Bộ não.</li>
        <li><b>Tệp tải lên:</b> tệp gốc và phần chữ trích ra. Chỉ tài khoản đã tải tệp lên đọc được. Giữ tới khi bạn xóa tệp ở Cài đặt → Quyền riêng tư, xóa đoạn chat duy nhất dùng tệp đó, hoặc xóa tài khoản; tệp nhiều người cùng tải lên được xóa khi người cuối cùng bỏ tệp.</li>
        <li><b>Sản phẩm và tệp tạo ra:</b> tệp do model tạo (giữ 30 ngày hoặc tới khi xóa đoạn chat; mỗi tài khoản tối đa 5 GB, đầy thì tệp mới không được lưu cho tới khi bạn xóa bớt hoặc tệp cũ hết hạn), giọng nói đã tạo, artifact, ứng dụng đã xuất bản và dữ liệu của chúng, kết quả công cụ (giữ 30 ngày hoặc tới khi xóa đoạn chat).</li>
        <li><b>Skill, plugin, connector, Autopilot và thông báo:</b> của riêng tài khoản bạn. Token kết nối được mã hóa
          trước khi lưu.</li>
        <li><b>Levitate:</b> phiên làm việc khi bật đồng bộ và tệp trong workspace (container riêng của bạn). Workspace không nằm trong bản sao lưu của máy chủ: hãy đẩy phần quan trọng lên GitHub hoặc tải về. Thư mục làm việc của code chạy trong chat tự xóa sau 24 giờ không dùng.</li>
        <li><b>Mức dùng:</b> số token, model, thời điểm từng lượt, để tính hạn mức.</li>
        <li><b>Báo lỗi bạn gửi:</b> nội dung, thông tin kỹ thuật và ảnh đính kèm (đã bỏ vị trí chụp). Chủ sở
          hữu máy chủ đọc và trả lời. Xóa khi bạn xóa tài khoản.</li>
        <li><b>Nhật ký lỗi:</b> thông báo lỗi kỹ thuật của trang và máy chủ, đã bỏ email và mã bí mật, không chứa tin nhắn. Lỗi đăng nhập gói AI gắn với tài khoản để quản trị viên giúp đăng nhập lại; các lỗi khác không gắn với tài khoản. Chỉ quản trị viên xem, giữ tối đa 30 ngày và 20.000 dòng, để sửa lỗi.</li>
        <li><b>Nhật ký bảo mật:</b> đăng ký, đăng nhập, thao tác quản trị, kèm email và IP, để phát hiện truy cập trái phép. Giữ 50.000 sự kiện gần nhất.</li>
      </ul>
      <h2>Đoạn chat và dự án</h2>
      <p>Đoạn chat, dự án và tùy chọn giao diện nằm trong trình duyệt này; đoạn chat và dự án còn được đồng bộ vào tài khoản của bạn trên máy chủ để dùng được trên nhiều thiết bị. Đoạn chat ẩn danh không đồng bộ vào tài khoản và không vào Bộ não hay bộ nhớ, nhưng vẫn đi qua máy chủ để tới nhà cung cấp AI: lượt trả lời bị xóa khoảng 10 phút sau khi xong, lịch sử phiên của ứng dụng AI bị xóa ngay sau mỗi lượt. Tệp bạn đính kèm và tệp code tạo ra vẫn theo thời hạn thường ở trên. Khi bạn tạo liên kết chia sẻ, một bản chụp của đoạn chat được lưu trên máy chủ và ai có liên kết đều xem được, cho tới khi bạn dừng chia sẻ. Xóa đoạn chat sẽ xóa nó khỏi máy chủ, cùng với phần Bộ não đã học từ nó, liên kết chia sẻ, lịch sử phiên của ứng dụng AI, kết quả công cụ và tệp chỉ đoạn chat đó dùng. Artifact giữ lại trừ khi bạn chọn xóa cùng lúc. Bản đã có trong sao lưu của máy chủ mất đi theo vòng xoay, tối đa khoảng 5 tuần.</p>
      <h2>Dữ liệu được gửi cho ai</h2>
      <ul>
        <li><b>Nhà cung cấp mô hình AI</b> (Anthropic, OpenAI, Google, xAI, DeepSeek và dịch vụ AI khác mà
          quản trị viên thêm vào): tin nhắn, tệp đính kèm, phần bộ nhớ và ghi chú Bộ não liên quan, kết quả
          công cụ của lượt đó, qua gói đăng ký bạn đã đăng nhập hoặc qua khóa API. Khi Synchro tự chọn model
          hoặc dùng Orchestra, một câu hỏi có thể đi tới nhiều hãng. Cách họ dùng dữ liệu theo chính sách
          của họ và gói của bạn.</li>
        <li><b>OpenAI hoặc Google (tìm theo nghĩa):</b> ghi chú Bộ não, các đoạn của tài liệu dài và câu hỏi
          dùng để tìm trong đó, khi máy chủ có khóa API cho việc này. Không có khóa thì việc tìm chạy ngay
          trên máy chủ.</li>
        <li><b>Replicate:</b> mô tả ảnh và ảnh gốc khi tạo hoặc sửa ảnh, nếu quản trị viên đã đặt khóa
          Replicate.</li>
        <li><b>ElevenLabs:</b> văn bản và âm thanh khi bạn dùng tính năng giọng nói.</li>
        <li><b>Hãng làm trình duyệt của bạn:</b> tiếng nói, khi bạn đọc chính tả hoặc trò chuyện bằng bộ
          nhận giọng nói có sẵn của trình duyệt.</li>
        <li><b>Microsoft, Google (giọng đọc video):</b> lời đọc, khi bạn nhờ làm video có giọng và đã bật
          truy cập mạng cho code.</li>
        <li><b>Connector, GitHub, trang web:</b> chỉ khi bạn kết nối hoặc yêu cầu; nội dung cần cho thao tác
          đó được gửi tới dịch vụ tương ứng.</li>
        <li><b>Composio, Zapier:</b> khi bạn nối ứng dụng qua hai dịch vụ này, họ giữ đăng nhập của ứng dụng
          đó, và yêu cầu cùng kết quả của mỗi thao tác đi qua máy chủ của họ.</li>
        <li><b>Jina hoặc Firecrawl:</b> địa chỉ trang web bạn thêm vào dự án, để đọc nội dung trang đó.</li>
        <li><b>Cloudflare:</b> địa chỉ IP và thông tin trình duyệt ở bước kiểm tra chống robot khi đăng ký,
          đăng nhập, đặt lại mật khẩu, nếu đã bật. Khi bật sao lưu ngoài máy chủ, kho lưu trữ của Cloudflare
          giữ một bản cơ sở dữ liệu và bản tệp của người dùng đã mã hóa trước khi gửi.</li>
        <li><b>Kho thư viện và phông chữ công khai</b> (jsDelivr, cdnjs, unpkg, SheetJS, Google Fonts): địa
          chỉ IP của người xem, khi một artifact hoặc khung xem tệp tải thư viện hay phông từ đó.</li>
        <li><b>DuckDuckGo:</b> tên miền của connector, để lấy biểu tượng; không kèm thông tin của bạn.</li>
        <li><b>Dịch vụ gửi thư:</b> địa chỉ email và nội dung thư xác minh, đặt lại mật khẩu và thông báo,
          nếu máy chủ gửi thư qua một dịch vụ bên ngoài.</li>
      </ul>
      <h2>Ai xem được</h2>
      <p>Trong giao diện, quản trị viên thấy email, tên, phiên đăng nhập, mức dùng và nhật ký bảo mật, không có màn hình đọc đoạn chat của người khác. Người vận hành máy chủ về mặt kỹ thuật có thể truy cập dữ liệu lưu trên máy chủ. Ứng dụng bạn chia sẻ bằng đường dẫn: mọi người có tài khoản Synchro và có đường dẫn đều mở được, kèm dữ liệu chung và bình luận của ứng dụng đó.</p>
      <h2>Chúng tôi không làm gì</h2>
      <ul>
        <li>Không bán hay chia sẻ dữ liệu cá nhân cho bên thứ ba để quảng cáo.</li>
        <li>Không dùng cookie quảng cáo hay theo dõi. Cookie chỉ dùng để giữ phiên đăng nhập và hoàn tất đăng nhập.</li>
      </ul>
      <h2>Xóa dữ liệu</h2>
      <p>Ở Cài đặt → Quyền riêng tư, bạn có thể tải về một tệp gồm hồ sơ, đoạn chat, dự án, artifact, bộ não và bộ nhớ,
        việc và kết quả của Autopilot, liên kết chia sẻ, connector, phiên Levitate, ứng dụng và dữ liệu của chúng,
        bình luận, skill và plugin, cùng danh sách tệp. Nội dung tệp tải lên và tệp tạo ra tải riêng từng tệp, ngay ở
        đó; tệp trong workspace tải ở Levitate. Tệp không gồm mật khẩu băm, khóa và token, mức dùng chi tiết, nhật
        ký bảo mật. Bạn cũng xóa được từng tệp đã tải lên ở đó.</p>
      <p>Bạn có thể xóa tài khoản bất cứ lúc nào trong Cài đặt → Tài khoản → Xóa tài khoản. Synchro xóa mọi dữ liệu nêu trên của bạn, đăng xuất các gói AI và xóa workspace. Nhật ký bảo mật giữ lại sự kiện nhưng bỏ email và IP, trừ dòng ghi nhận việc xóa tài khoản. Dữ liệu còn trong bản sao lưu của máy chủ (nếu có) mất đi theo vòng xoay, tối đa khoảng 5 tuần. Dữ liệu đã gửi cho nhà cung cấp AI hoặc dịch vụ bạn kết nối do họ giữ theo chính sách của họ.</p>
      <h2>Liên hệ</h2>
      <p>Nếu có câu hỏi về quyền riêng tư, hãy liên hệ quản trị viên Synchro qua email hỗ trợ hiển thị trên màn hình đăng nhập.</p>
    </LegalDoc>
  );
}
