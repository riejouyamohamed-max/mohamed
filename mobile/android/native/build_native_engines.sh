#!/usr/bin/env bash
set -euo pipefail

# Build native Android VPN engine binaries for arm64-v8a and armeabi-v7a:
# - libhev-socks5-tunnel.so (hev-socks5-tunnel JNI tun2socks)
# - libdnstt.so             (SlowDNS dnstt-client)
# - libxray.so              (V2Ray / Xray-core)
# - libhysteria2.so         (Hysteria2 QUIC)
# - libovpnexec.so          (OpenVPN 2.6.10 + OpenSSL 3.2.2 static + Android tun-fd patch)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
JNILIBS_DIR="$ANDROID_DIR/app/src/main/jniLibs"
WORK_DIR="${RUNNER_TEMP:-/tmp}/ybvpn-native-build"

mkdir -p "$WORK_DIR" "$JNILIBS_DIR/arm64-v8a" "$JNILIBS_DIR/armeabi-v7a"

if [ -z "${ANDROID_NDK_HOME:-}" ]; then
  ANDROID_NDK_HOME="$(find "${ANDROID_HOME:-$HOME/Android/Sdk}/ndk" -maxdepth 1 -mindepth 1 | sort -V | tail -n 1 || true)"
fi
if [ -z "${ANDROID_NDK_HOME:-}" ] || [ ! -d "$ANDROID_NDK_HOME" ]; then
  echo "ERREUR: ANDROID_NDK_HOME introuvable."
  exit 1
fi

TOOLCHAIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64"
SYSROOT="$TOOLCHAIN/sysroot"
API_LEVEL=26

echo "=== NDK: $ANDROID_NDK_HOME | Output: $JNILIBS_DIR ==="

# -----------------------------------------------------------------------------
# 1. hev-socks5-tunnel -> libhev-socks5-tunnel.so
# -----------------------------------------------------------------------------
echo ">>> [1/5] Compilation hev-socks5-tunnel (libhev-socks5-tunnel.so)..."
HEV_DIR="$WORK_DIR/hev-socks5-tunnel"
if [ ! -d "$HEV_DIR" ]; then
  git clone --depth 1 --recursive https://github.com/heiher/hev-socks5-tunnel.git "$HEV_DIR"
fi
mkdir -p "$WORK_DIR/hev_ndk/jni"
ln -sfn "$HEV_DIR" "$WORK_DIR/hev_ndk/jni/hev-socks5-tunnel"
cat > "$WORK_DIR/hev_ndk/jni/Android.mk" <<'EOF'
LOCAL_PATH := $(call my-dir)
include $(LOCAL_PATH)/hev-socks5-tunnel/Android.mk
EOF
cat > "$WORK_DIR/hev_ndk/jni/Application.mk" <<'EOF'
APP_ABI := arm64-v8a armeabi-v7a
APP_PLATFORM := android-26
APP_CFLAGS := -DPKGNAME=com/youngboy/vpn/engine -DCLSNAME=HevTunBridge
EOF

"$ANDROID_NDK_HOME/ndk-build" \
  NDK_PROJECT_PATH="$WORK_DIR/hev_ndk" \
  APP_BUILD_SCRIPT="$WORK_DIR/hev_ndk/jni/Android.mk" \
  NDK_APPLICATION_MK="$WORK_DIR/hev_ndk/jni/Application.mk" \
  NDK_LIBS_OUT="$JNILIBS_DIR" \
  -j"$(nproc)"
rm -f "$JNILIBS_DIR/arm64-v8a/hev-socks5-tunnel-bin" "$JNILIBS_DIR/armeabi-v7a/hev-socks5-tunnel-bin"

# -----------------------------------------------------------------------------
# Helper for Go NDK CGO builds
# -----------------------------------------------------------------------------
build_go_binary() {
  local repo_dir="$1"
  local pkg="$2"
  local out_name="$3"

  echo ">>> Build Go $out_name ($pkg)..."
  (
    cd "$repo_dir"
    # arm64-v8a
    CGO_ENABLED=1 GOOS=android GOARCH=arm64 \
      CC="$TOOLCHAIN/bin/aarch64-linux-android${API_LEVEL}-clang" \
      go build -trimpath -ldflags="-s -w -checklinkname=0" -o "$JNILIBS_DIR/arm64-v8a/$out_name" "$pkg"
    # armeabi-v7a
    CGO_ENABLED=1 GOOS=android GOARCH=arm GOARM=7 \
      CC="$TOOLCHAIN/bin/armv7a-linux-androideabi${API_LEVEL}-clang" \
      go build -trimpath -ldflags="-s -w -checklinkname=0" -o "$JNILIBS_DIR/armeabi-v7a/$out_name" "$pkg"
  )
}

# -----------------------------------------------------------------------------
# 2. SlowDNS dnstt-client -> libdnstt.so
# -----------------------------------------------------------------------------
echo ">>> [2/5] Compilation dnstt-client (libdnstt.so)..."
DNSTT_DIR="$WORK_DIR/dnstt"
if [ ! -d "$DNSTT_DIR/.git" ]; then
  rm -rf "$DNSTT_DIR"
  git clone https://www.bamsoftware.com/git/dnstt.git "$DNSTT_DIR"
fi
build_go_binary "$DNSTT_DIR" "./dnstt-client" "libdnstt.so"

# -----------------------------------------------------------------------------
# 3. Xray-core -> libxray.so
# -----------------------------------------------------------------------------
echo ">>> [3/5] Compilation Xray-core (libxray.so)..."
XRAY_DIR="$WORK_DIR/Xray-core"
if [ ! -d "$XRAY_DIR" ]; then
  git clone --depth 1 https://github.com/XTLS/Xray-core.git "$XRAY_DIR"
fi
build_go_binary "$XRAY_DIR" "./main" "libxray.so"

# -----------------------------------------------------------------------------
# 4. Hysteria2 -> libhysteria2.so
# -----------------------------------------------------------------------------
echo ">>> [4/5] Compilation Hysteria2 (libhysteria2.so)..."
HY2_DIR="$WORK_DIR/hysteria"
if [ ! -d "$HY2_DIR" ]; then
  git clone --depth 1 https://github.com/apernet/hysteria.git "$HY2_DIR"
fi
build_go_binary "$HY2_DIR" "./app" "libhysteria2.so"

# -----------------------------------------------------------------------------
# 5. OpenSSL 3.2.2 + OpenVPN 2.6.10 -> libovpnexec.so
# -----------------------------------------------------------------------------
echo ">>> [5/5] Compilation OpenVPN 2.6.10 + OpenSSL 3.2.2 (libovpnexec.so)..."
OPENSSL_VER="3.2.2"
OPENVPN_VER="2.6.10"

if [ ! -f "$WORK_DIR/openssl-${OPENSSL_VER}.tar.gz" ]; then
  curl -fsSL "https://github.com/openssl/openssl/releases/download/openssl-${OPENSSL_VER}/openssl-${OPENSSL_VER}.tar.gz" -o "$WORK_DIR/openssl-${OPENSSL_VER}.tar.gz"
fi
if [ ! -f "$WORK_DIR/openvpn-${OPENVPN_VER}.tar.gz" ]; then
  curl -fsSL "https://swupdate.openvpn.org/community/releases/openvpn-${OPENVPN_VER}.tar.gz" -o "$WORK_DIR/openvpn-${OPENVPN_VER}.tar.gz"
fi

build_openvpn_abi() {
  local abi="$1"
  local openssl_target="$2"
  local host_triplet="$3"
  local clang_prefix="$4"
  local abi_work="$WORK_DIR/ovpn_$abi"

  rm -rf "$abi_work"
  mkdir -p "$abi_work"
  tar -xzf "$WORK_DIR/openssl-${OPENSSL_VER}.tar.gz" -C "$abi_work"
  tar -xzf "$WORK_DIR/openvpn-${OPENVPN_VER}.tar.gz" -C "$abi_work"

  export ANDROID_NDK_ROOT="$ANDROID_NDK_HOME"
  export PATH="$TOOLCHAIN/bin:$PATH"

  local ssl_dir="$abi_work/openssl-${OPENSSL_VER}"
  local ssl_prefix="$abi_work/ssl-install"
  (
    cd "$ssl_dir"
    unset CC CXX AR RANLIB STRIP LD
    ./Configure "$openssl_target" -D__ANDROID_API__=$API_LEVEL -DOPENSSL_TLS_SECURITY_LEVEL=1 --prefix="$ssl_prefix" --libdir=lib no-shared no-tests
    make -j"$(nproc)"
    make install_sw
  )

  local ovpn_dir="$abi_work/openvpn-${OPENVPN_VER}"
  python3 "$SCRIPT_DIR/patch_openvpn_android.py" "$ovpn_dir/src/openvpn/tun.c"
  python3 - "$ovpn_dir/configure" <<'OVPN_CONF_PY'
import pathlib, re, sys
p = pathlib.Path(sys.argv[1])
txt = p.read_text(encoding="utf-8")
txt, n = re.subn(
    r'as_fn_error \$\? "libcap-ng package not found[^\n]*',
    'echo "libcap-ng skipped for Android" >&2',
    txt,
)
txt = re.sub(r'OPTIONAL_LIBCAPNG_CFLAGS="[^"]*"', 'OPTIONAL_LIBCAPNG_CFLAGS=""', txt)
txt = re.sub(r'OPTIONAL_LIBCAPNG_LIBS="[^"]*"', 'OPTIONAL_LIBCAPNG_LIBS=""', txt)
txt = txt.replace('#define HAVE_LIBCAPNG 1', '/* HAVE_LIBCAPNG disabled for Android */')
p.write_text(txt, encoding="utf-8")
print(f"Patched {p} (libcap-ng error guards replaced: {n})")
OVPN_CONF_PY

  (
    cd "$ovpn_dir"
    export CC="$TOOLCHAIN/bin/${clang_prefix}${API_LEVEL}-clang"
    export AR="$TOOLCHAIN/bin/llvm-ar"
    export RANLIB="$TOOLCHAIN/bin/llvm-ranlib"
    export STRIP="$TOOLCHAIN/bin/llvm-strip"
    export PKG_CONFIG_LIBDIR="$ssl_prefix/lib/pkgconfig"
    export CFLAGS="-I$ssl_prefix/include --sysroot=$SYSROOT -D__ANDROID_API__=$API_LEVEL -O2 -fPIE"
    export LDFLAGS="-L$ssl_prefix/lib --sysroot=$SYSROOT -pie"
    export OPENSSL_CFLAGS="-I$ssl_prefix/include"
    export OPENSSL_LIBS="-L$ssl_prefix/lib -lssl -lcrypto -ldl -lz"

    ./configure \
      --host="$host_triplet" \
      --disable-plugins \
      --disable-debug \
      --disable-lzo \
      --disable-lz4 \
      --disable-dco \
      --disable-systemd \
      --disable-selinux \
      ac_cv_func_getpass=no

    make -j"$(nproc)"
    "$STRIP" src/openvpn/openvpn
    cp src/openvpn/openvpn "$JNILIBS_DIR/$abi/libovpnexec.so"
  )
}

build_openvpn_abi "arm64-v8a" "android-arm64" "aarch64-linux-android" "aarch64-linux-android"
build_openvpn_abi "armeabi-v7a" "android-arm" "arm-linux-androideabi" "armv7a-linux-androideabi"

echo "=== Tous les moteurs natifs Android sont compilés : ==="
ls -lh "$JNILIBS_DIR/arm64-v8a/" "$JNILIBS_DIR/armeabi-v7a/"
