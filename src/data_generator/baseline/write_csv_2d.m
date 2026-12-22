function write_csv_2d(path, names, values)
%WRITE_CSV_2D  Ghi một file CSV: một dòng tên cột, sau đó mỗi dòng một mẫu.

fid = fopen(path, 'w');
if fid < 0
    error('Không ghi được file %s.', path);
end
closer = onCleanup(@() fclose(fid));
fprintf(fid, '%s\n', strjoin(names, ','));
format = [strjoin(repmat({'%.12g'}, 1, numel(names)), ',') '\n'];
fprintf(fid, format, values.');
end
