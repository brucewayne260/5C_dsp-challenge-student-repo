def pytest_configure(config):
    config.addinivalue_line("markers", "matlab: cần MATLAB (bỏ qua bằng -m \"not matlab\")")
