// Hai bước của tab 3D: lấy dữ liệu, rồi kết hợp (plan-simulation-3d.md, mục 7 điểm 2). Không đụng DOM.
// Mỗi bước nhiều nhất một yêu cầu đang chạy; khi xong thì làm theo giá trị mới nhất.
// getData trả {data_id, ...}; ở chế độ ví dụ lưu sẵn có thể kèm {stored: fusion, storedOptions}.
export function createFlow({ getData, getFusion, onData, onFusion, onState = () => {}, onError, solver = true }) {
  let wanted = null;       // { params, options } theo bảng điều chỉnh
  let data = null;         // { key, id, params, number } dữ liệu đang hiện
  let fused = null;        // khóa của kết quả đang hiện; chỉ thuộc về dữ liệu đang hiện
  let running = { data: false, solve: false };
  let failed = { data: null, solve: null };
  let number = 0;
  let lost = 0;            // số lần máy chủ báo đã bỏ dữ liệu (410) kể từ lần giải được
  let dead = false;

  const keyOf = (object) => JSON.stringify(object, Object.keys(object).sort());
  const solveKey = () => `${data.id}|${keyOf(wanted.options)}`;
  const dataCurrent = () => data !== null && data.key === keyOf(wanted.params);

  function report() {
    const current = dataCurrent();
    const upToDate = current && fused === solveKey();
    // Không bao giờ hiện "đang kết hợp" mãi: không có bộ giải hoặc đã lỗi thì nói khác.
    let fusionState = 'solving';
    if (!solver) fusionState = 'unavailable';
    else if (failed.data === keyOf(wanted.params) || (current && failed.solve === solveKey())) fusionState = 'none';
    onState({
      phase: running.data ? 'data' : running.solve ? 'solve' : 'idle',
      dataStale: !current,
      fusionStale: !upToDate,
      fusionState,
    });
  }

  function pump() {
    if (dead) return;
    if (!dataCurrent()) {
      // Không giải trên dữ liệu cũ: chờ dữ liệu mới trước.
      if (!running.data && failed.data !== keyOf(wanted.params)) startData();
    } else if (solver && !running.solve && fused !== solveKey() && failed.solve !== solveKey()) {
      startSolve();
    }
    report();
  }

  function show(answer, params, key, n) {
    data = { key, id: answer.data_id, params, number: n };
    fused = null;           // kết quả của dữ liệu cũ biến mất và không quay lại
    onData(answer, params);
    if (answer.stored) {
      // Kết quả lưu sẵn: dùng luôn nếu đúng tùy chọn, hoặc nếu không giải được thì chỉ có nó.
      if (!solver || keyOf(answer.storedOptions) === keyOf(wanted.options)) {
        fused = `${data.id}|${keyOf(answer.storedOptions)}`;
        onFusion(answer.stored, params, answer.storedOptions);
      }
    }
  }

  async function startData() {
    const { params } = wanted;
    const key = keyOf(params);
    const n = ++number;
    running.data = true;
    try {
      const answer = await getData(params, n);
      running.data = false;
      if (dead) return;
      // Người đọc đã quay về giá trị của dữ liệu đang hiện thì câu trả lời này thừa.
      const superfluous = key !== keyOf(wanted.params) && dataCurrent();
      if (!superfluous && (!data || n > data.number)) show(answer, params, key, n);
    } catch (error) {
      running.data = false;
      if (dead) return;
      failed.data = key;
      // 409: việc đang chờ đã bị bỏ hay bị thay; không báo, không tự gửi lại.
      if (error.status !== 409 && key === keyOf(wanted.params)) onError(error, 'data');
    }
    pump();
  }

  async function startSolve() {
    const { options } = wanted;
    const { id, params } = data;
    const key = solveKey();
    const n = ++number;
    running.solve = true;
    try {
      const answer = await getFusion(id, options, n);
      running.solve = false;
      if (dead) return;
      // Chỉ vẽ kết quả trên đúng dữ liệu có cùng data_id; bị vượt bởi tùy chọn mới vẫn vẽ.
      if (data?.id === id && (answer.data_id ?? id) === id) {
        lost = 0;
        fused = key;
        onFusion(answer, params, options);
      }
    } catch (error) {
      running.solve = false;
      if (dead) return;
      if (error.status === 409) {
        // Việc đang chờ bị việc mới hơn thay: bỏ qua, không báo, không tự gửi lại.
        failed.solve = key;
      } else if (error.status === 410 && ++lost < 2) {
        if (data?.id === id) data = null;    // xin lại dữ liệu cùng tham số, rồi giải thêm một lần
      } else {
        failed.solve = key;
        // Lỗi (kể cả 500 và 410 lần hai) được báo kèm nút "Thử lại"; không bao giờ tự lặp.
        if (data?.id === id && key === solveKey()) onError(error, 'solve');
      }
    }
    pump();
  }

  function retry() {
    failed = { data: null, solve: null };
    lost = 0;
    pump();
  }

  return {
    want(params, options) {
      if (dead) return;
      wanted = { params: { ...params }, options: { ...options } };
      retry();              // người đọc chủ động đổi thì được thử lại
    },
    retry() { if (!dead && wanted) retry(); },
    destroy() { dead = true; },
  };
}
