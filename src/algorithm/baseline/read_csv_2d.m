function table = read_csv_2d(path, names)
%READ_CSV_2D  Đọc file CSV, lấy các cột theo TÊN (thứ tự cột tuỳ ý).
%   table.<tên cột> là vectơ cột các số.

[~, base, ext] = fileparts(path);
file = [base ext];
if ~isfile(path)
    error('Thiếu file %s.', file);
end
text = string(fileread(path, 'Encoding', 'UTF-8'));
text = erase(text, char(65279));                  % bỏ ký hiệu đầu file (BOM) nếu có
lines = strip(splitlines(text));
numbers = find(lines ~= "");                      % số dòng thật trong file
lines = lines(numbers);
if numel(lines) < 2
    error('File %s không có dữ liệu.', file);
end

header = strip(erase(split(lines(1), ','), '"'));
body = lines(2:end);
numbers = numbers(2:end);
wrong = find(count(body, ',') ~= numel(header) - 1, 1);
if ~isempty(wrong)
    error('File %s, dòng %d: số ô không bằng số cột (%d). Số thập phân phải dùng dấu chấm.', ...
        file, numbers(wrong), numel(header));
end
cells = split(join(body, ','), ',');
cells = reshape(cells, numel(header), numel(body)).';

table = struct();
for k = 1:numel(names)
    column = find(header == names{k});
    if numel(column) ~= 1
        error('File %s phải có đúng một cột "%s".', file, names{k});
    end
    values = str2double(cells(:, column));
    bad = find(~isfinite(values) | imag(values) ~= 0, 1);
    if ~isempty(bad)
        error('File %s, dòng %d, cột "%s": ô không phải là số.', file, numbers(bad), names{k});
    end
    table.(names{k}) = real(values);
end
end
