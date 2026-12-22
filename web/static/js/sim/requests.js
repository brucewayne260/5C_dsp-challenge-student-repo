// Gửi yêu cầu mô phỏng: một yêu cầu đang chạy, một yêu cầu chờ, cái mới nhất thắng.
// Không đụng tới DOM, nên kiểm thử được bằng Node.
export function createRequester({ send, onAnswer, onError }) {
  let number = 0;          // số của yêu cầu gửi gần nhất
  let shown = 0;           // câu trả lời có số nhỏ hơn mức này thì bỏ
  let running = false;
  let waiting = null;
  let dead = false;

  async function start(params) {
    running = true;
    const n = ++number;
    let answer;
    let error;
    try {
      answer = await send(params, n);
    } catch (err) {
      error = err;
    }
    running = false;
    if (dead) return;
    // Chuyển sang yêu cầu đang chờ trước, để lỗi khi vẽ không làm mất nó.
    const next = waiting;
    waiting = null;
    if (next) start(next.params);
    if (error) {
      // Lỗi của giá trị cũ không còn đáng báo khi đã có giá trị mới đang gửi.
      if (!next && n > shown) onError(error, params);
    } else if (answer.request >= n && n > shown) {
      shown = n;
      onAnswer(answer, params);
    }
  }

  return {
    request(params) {
      if (dead) return;
      const copy = { ...params };
      if (running) waiting = { params: copy };
      else start(copy);
    },
    // Bỏ mọi câu trả lời chưa về, ví dụ khi người đọc mở một ví dụ lưu sẵn.
    cancel() {
      shown = number;
      waiting = null;
    },
    destroy() {
      dead = true;
      waiting = null;
    },
  };
}
