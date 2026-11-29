"""Generate study oracle vectors using an isolated TA-Lib v0.8.3 shared library.

Build upstream tag v0.8.3 (62021c1d14ef5499505af5547384cab509adf3fc)
with cmake -S <source> -B <build> -DBUILD_STATIC_LIBS=OFF -DBUILD_DEV_TOOLS=OFF
and cmake --build <build> --config Release. No installation is required.
Run python3 scripts/ci/generate-ta-oracle.py <full path to library> and compare
stdout to crates/allegedly-studies/tests/fixtures/ta-lib-0.8.3.tsv.
"""
import ctypes as c
import sys

lib = c.CDLL(sys.argv[1])
lib.TA_GetVersionString.restype = c.c_char_p
version = lib.TA_GetVersionString().decode()
if version.split()[0] != "0.8.3":
    raise ValueError(f"expected TA-Lib 0.8.3, found {version}")
if lib.TA_Initialize() != 0:
    raise RuntimeError("TA_Initialize failed")

cases = [
    (3, [10, 12, 14, 16, 14, 18]),
    (4, [100, 102, 104, 103, 106, 104]),
    (3, [100] * 6 + [101, 102, 102, 101, 98]),
    (2, [5, 4, 3, 2, 1]),
    (14, [100 + ((i * 47) % 79) / 16 for i in range(48)]),
    (6, [1, 2, 3]),
]
print("indicator\tperiod\tcloses\texpected")
for period, closes in cases:
    size = len(closes)
    array = c.c_double * size
    for name in ["SMA", "EMA", "RSI"]:
        begin, count = c.c_int(), c.c_int()
        output = array()
        status = getattr(lib, "TA_" + name)(
            0, size - 1, array(*closes), period, c.byref(begin), c.byref(count), output
        )
        if status != 0:
            raise RuntimeError(f"TA_{name} failed with {status}")
        expected = ["nan"] * size
        expected[begin.value : begin.value + count.value] = map(repr, output[:count.value])
        print(name, period, ",".join(map(str, closes)), ",".join(expected), sep="\t")
if lib.TA_Shutdown() != 0:
    raise RuntimeError("TA_Shutdown failed")
