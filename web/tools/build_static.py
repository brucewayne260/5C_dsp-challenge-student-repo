"""Tạo bản web tĩnh: một thư mục chỉ có file, đặt lên GitHub Pages (hay bất kỳ nơi nào phục vụ file) là chạy.

    python web/tools/build_static.py <thư mục ra> [--base ten-thu-muc] [--repo <địa chỉ kho mã>]

--base là phần đường dẫn đứng trước trang: bỏ trống khi trang nằm ở gốc tên miền (ten.github.io),
"ins-gps-5c" khi trang là trang của một kho (ten.github.io/ins-gps-5c/).
Chỉ cần Python và numpy (đọc bộ 3D lưu sẵn); không gọi MATLAB, không mở cổng nào.
Bản tĩnh dùng chính các file trong web/static và web/content, câu trả lời của máy chủ được lưu thành file JSON,
hình là ảnh trong web/content/img/still (tạo bằng web/tools/capture_still.mjs).
"""
import argparse
import html
import json
import os
import re
import shutil
import sys

WEB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(WEB)
sys.path.insert(0, WEB)
import server  # noqa: E402

REPO = "https://github.com/brucewayne260/5C_dsp-challenge-student-repo"
MARK = ".insgps-static"                        # dấu của thư mục do chương trình này tạo, để dám xoá khi tạo lại
SKIP = {"login.html", "login.css", "plotly.min.js"}     # không có đăng nhập; hình là ảnh nên không cần Plotly
GUIDE_NOTE = ("> **Lưu ý:** bài này viết cho bản đầy đủ, chạy trên máy có MATLAB. Trên trang bạn đang xem, [Mô phỏng](/mo-phong) "
              "là ảnh và số của các ví dụ đã tính sẵn, kèm phần phát lại chuyển động; các thanh trượt bị khóa. "
              "Muốn tự chỉnh, xem [mã nguồn và hướng dẫn](%s).\n")

README = """# Kết hợp IMU và GPS: bản web tĩnh

Các file ở đây do `web/tools/build_static.py` tạo ra, đừng sửa tay: lần tạo sau sẽ ghi đè.
Mã nguồn, dữ liệu và hướng dẫn: <%s>

Giấy phép của thư viện và dữ liệu bên khác: [licenses.txt](licenses.txt).
"""


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as fh:
        fh.write(data if isinstance(data, bytes) else data.encode("utf-8"))


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def answers():
    """Địa chỉ /api/... -> câu trả lời, lấy từ chính các hàm của máy chủ hoặc từ web/sample."""
    out = {name: server.GET_API["/api/" + name]() for name in ("code", "sim/parameters", "sim/samples", "sim3d/parameters", "sim3d/samples")}
    for name, file in (("baseline/sample", "run"), ("noise-sweep", "noise_sweep"), ("fault-study", "fault_study"),
                       ("real-study", "real_study"), ("real-study-v2", "real_study_v2")):
        out[name] = server.read_json(os.path.join(server.SAMPLE, file + ".json"))
    for item in out["sim/samples"]["samples"]:
        file = server.SAMPLE_FILES.get(item["name"], item["name"]) + ".json"
        out["sim/samples/" + item["name"]] = server.read_json(os.path.join(server.SAMPLE, "sim", file))
    for item in out["sim3d/samples"]["samples"]:
        out["sim3d/samples/" + item["name"]] = server.api_sim3d_sample(item["name"])
    table = server.REAL.table()
    out["real/info"] = {"available": False, "parameters": table["parameters"], "groups": table["groups"]}
    out["status"] = {"matlab": "off", "matlab_error": "", "solver3d": "off", "sample": True, "katex": True, "public": False}
    return out


def pages(nav):
    """(địa chỉ, tên trang) của mọi trang trong mục lục."""
    for group in nav["groups"]:
        for item in group["items"]:
            for page in [item] + item.get("children", []):
                yield page["path"], page["title"]


def shell(base, repo):
    """index.html của bản tĩnh; tiêu đề điền sau bằng {TITLE}."""
    text = read(os.path.join(server.STATIC, "index.html"))
    config = json.dumps({"static": True, "base": base, "repo": repo})
    note = ('<footer class="site-note">Bản web tĩnh của nhóm 5C: mọi kết quả đã được tính sẵn bằng MATLAB và GTSAM. '
            '<a href="%s" target="_blank" rel="noopener">Mã nguồn</a> · '
            '<a href="%slicenses.txt" target="_blank" rel="noopener">Giấy phép phần mềm và dữ liệu</a></footer>'
            % (html.escape(repo), base))
    changes = [("<script>\n(function () {", "<script>window.__site = %s;</script>\n<script>\n(function () {" % config),
               ("<title>Kết hợp IMU và GPS</title>", "<title>{TITLE}</title>"),
               ('<a class="brand" href="/">', '<a class="brand" href="%s">' % base),
               ('aria-label="Bài trước và bài sau"></nav>', 'aria-label="Bài trước và bài sau"></nav>\n    ' + note)]
    for old, new in changes:
        if text.count(old) != 1:
            raise SystemExit("index.html đã đổi, không tìm thấy đúng một chỗ: " + old)
        text = text.replace(old, new)
    text = re.sub(r"""(["'])/static/""", lambda m: m.group(1) + base + "static/", text)
    left = re.findall(r"""(?:href|src)=["']/(?!/)[^"']*""", text.replace('="' + base, '="@') if base != "/" else "")
    if left:
        raise SystemExit("index.html còn địa chỉ chưa đổi: " + ", ".join(left))
    return text


def prepare(out):
    """Thư mục ra phải trống, chưa có, hoặc do chương trình này tạo (có file dấu). Giữ nguyên .git và CNAME."""
    if os.path.isdir(out) and os.listdir(out):
        rest = [n for n in os.listdir(out) if n not in (".git", "CNAME")]
        if rest and not os.path.isfile(os.path.join(out, MARK)):
            raise SystemExit("Thư mục %s có file khác, không phải bản web tĩnh cũ. Hãy chọn thư mục trống." % out)
        for name in rest:
            path = os.path.join(out, name)
            shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)
    os.makedirs(out, exist_ok=True)


def build(out, base="/", repo=REPO):
    base = "/%s/" % base.strip("/") if base.strip("/") else "/"
    if not re.fullmatch(r"/([A-Za-z0-9._-]+/)*", base):
        raise SystemExit("--base chỉ gồm chữ, số và các dấu . _ - /, ví dụ ins-gps-5c")
    out = os.path.abspath(out)
    prepare(out)
    write(os.path.join(out, MARK), "web/tools/build_static.py\n")
    write(os.path.join(out, ".nojekyll"), "")
    write(os.path.join(out, "README.md"), README % repo)
    shutil.copytree(server.STATIC, os.path.join(out, "static"), ignore=lambda _, names: SKIP & set(names))
    shutil.copytree(server.CONTENT, os.path.join(out, "content"))
    shutil.copyfile(os.path.join(ROOT, "THIRD_PARTY_LICENSES.md"), os.path.join(out, "licenses.txt"))

    guide = os.path.join(out, "content", "documentation", "simulation-guide.md")
    title, rest = read(guide).split("\n", 1)
    write(guide, title + "\n\n" + GUIDE_NOTE % repo + rest)

    for name, data in answers().items():
        write(os.path.join(out, "api", name + ".json"), json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")))
    for name in server.FILE_NAMES:
        shutil.copyfile(os.path.join(server.SAMPLE, name), _made(os.path.join(out, "api", "baseline", "files", "sample", name)))

    # Mỗi địa chỉ có file riêng, nên mở thẳng hay tải lại trang nào cũng được; địa chỉ lạ thì 404.html tự báo.
    page = shell(base, repo)
    site = "Kết hợp IMU và GPS"
    write(os.path.join(out, "index.html"), page.replace("{TITLE}", site))
    write(os.path.join(out, "404.html"), page.replace("{TITLE}", site))
    for path, name in pages(json.loads(read(os.path.join(server.CONTENT, "nav.json")))):
        write(os.path.join(out, *path.strip("/").split("/"), "index.html"), page.replace("{TITLE}", html.escape("%s · %s" % (name, site))))
    return out


def _made(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def main():
    parser = argparse.ArgumentParser(description="Tạo bản web tĩnh")
    parser.add_argument("out")
    parser.add_argument("--base", default="/")
    parser.add_argument("--repo", default=REPO)
    args = parser.parse_args()
    out = build(args.out, args.base, args.repo)
    files = [os.path.join(d, f) for d, dirs, names in os.walk(out) if ".git" not in os.path.relpath(d, out).split(os.sep) for f in names]
    print("%d file, %.1f MB: %s" % (len(files), sum(map(os.path.getsize, files)) / 1e6, out))


if __name__ == "__main__":
    main()
