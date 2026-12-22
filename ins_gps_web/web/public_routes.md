# Route inventory of web/server.py (public mode, plan-public.md 10.2)

Every request in public mode passes one gate before anything else. Without a valid session only the four rows marked **open** answer; every other row, and every path not listed, answers 303 to `/dang-nhap?next=...` when the request accepts `text/html`, otherwise 401 JSON. With a session, methods other than GET and POST answer 405. The test `web/tests/python/test_public.py` reads this file and the dispatch tables (`GET_API`, `POST_API`) and checks that both agree.

## Fixed paths

| Method | Path | Notes |
|---|---|---|
| GET | `/dang-nhap` | **open** (login page); with a session: 303 to `/` |
| GET | `/static/login.css` | **open** |
| GET | `/static/login.js` | **open** |
| POST | `/api/login` | **open**; body at most 1 KB |
| POST | `/api/logout` | session |
| GET | `/api/session` | session; does not refresh the idle time |
| GET | `/api/status` | session; does not refresh the idle time; no paths, no process numbers |
| GET | `/api/code` | session |
| GET | `/api/sim3d/parameters` | session |
| GET | `/api/real/info` | session |
| GET | `/api/sim3d/samples` | session |
| GET | `/api/sim/parameters` | session |
| GET | `/api/sim/samples` | session |
| GET | `/api/baseline/sample` | session |
| GET | `/api/noise-sweep` | session |
| GET | `/api/fault-study` | session |
| GET | `/api/real-study` | session |
| GET | `/api/real-study-v2` | session |
| POST | `/api/baseline/run` | session; MATLAB slot |
| POST | `/api/baseline/run-files` | session; MATLAB slot; upload limits |
| POST | `/api/sim/run` | session; MATLAB slot |
| POST | `/api/sim/download` | session; MATLAB slot |
| POST | `/api/sim/figure` | session; MATLAB slot |
| POST | `/api/sim/sweep` | session; one per session, one running in the server |
| POST | `/api/sim3d/data` | session; MATLAB slot |
| POST | `/api/sim3d/solve` | session; 3D rules |
| POST | `/api/sim3d/leave` | session |
| POST | `/api/real/run` | session; MATLAB slot |
| POST | `/api/real/download` | session; MATLAB slot |

## Patterns and families

| Method | Pattern | Notes |
|---|---|---|
| GET | `/api/baseline/files/<id>/<name>.csv\|json` | session and owner; other session: 404; `sample` is shared |
| GET | `/api/sim/samples/<name>` | session; stored examples, shared, read only |
| GET | `/api/sim3d/samples/<name>` | session; stored examples, shared, read only |
| GET | `/api/sim/sweep/<id>` | session and owner; does not refresh the idle time |
| POST | `/api/sim/sweep/<id>/stop` | session and owner |
| GET | `/static/<any>` | session (except the two login files above); path checked to stay inside `web/static` |
| GET | `/content/<any>` | session; path checked to stay inside `web/content` |
| GET | pages `/`, `/gioi-thieu`, `/quickstart`, `/documentation`, `/documentation/<name>`, `/mo-phong`, `/glossary` | session; serve `index.html` |
| GET | any other path asking `text/html` | session; `index.html` with status 404 |
| any | everything else | 404 with a session; 401 or 303 without |

Methods HEAD, PUT, DELETE, PATCH, OPTIONS and any other: 401 or 303 without a session, 405 with one; no CORS header is ever sent.
