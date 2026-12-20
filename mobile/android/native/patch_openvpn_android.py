#!/usr/bin/env python3
"""
Patch OpenVPN 2.6.x src/openvpn/tun.c so Linux open_tun() obtains a TUN file
descriptor from the Android VpnService controller via a Unix domain socket
(YBVPN_CTL_SOCK) using SCM_RIGHTS when running inside YoungBoy VPN.
"""
import pathlib
import re
import sys

HELPER_CODE = r'''
/* === YoungBoy VPN Android TUN FD Handoff === */
#include <sys/un.h>
#include <arpa/inet.h>
#include <fcntl.h>

static int
ybvpn_open_android_tun(struct tuntap *tt)
{
    const char *sock_path = getenv("YBVPN_CTL_SOCK");
    if (!sock_path || !sock_path[0])
    {
        return -1;
    }

    int s = socket(AF_UNIX, SOCK_STREAM, 0);
    if (s < 0)
    {
        msg(M_ERR, "YBVPN: socket(AF_UNIX) failed");
        return -1;
    }

    struct sockaddr_un addr;
    memset(&addr, 0, sizeof(addr));
    addr.sun_family = AF_UNIX;
    if (strlen(sock_path) >= sizeof(addr.sun_path))
    {
        close(s);
        return -1;
    }
    strncpy(addr.sun_path, sock_path, sizeof(addr.sun_path) - 1);

    if (connect(s, (struct sockaddr *)&addr, sizeof(addr)) < 0)
    {
        msg(M_ERR, "YBVPN: connect(%s) failed", sock_path);
        close(s);
        return -1;
    }

    char local_str[INET_ADDRSTRLEN] = "10.8.0.2";
    char mask_str[INET_ADDRSTRLEN] = "255.255.255.0";
    if (tt->local)
    {
        struct in_addr ia;
        ia.s_addr = htonl(tt->local);
        inet_ntop(AF_INET, &ia, local_str, sizeof(local_str));
    }
    if (tt->remote_netmask)
    {
        struct in_addr ia;
        ia.s_addr = htonl(tt->remote_netmask);
        inet_ntop(AF_INET, &ia, mask_str, sizeof(mask_str));
    }
    int mtu = 1400;

    char req[160];
    int req_len = snprintf(req, sizeof(req), "OPENTUN %s %s %d\n", local_str, mask_str, mtu);
    if (req_len <= 0 || send(s, req, (size_t)req_len, 0) != req_len)
    {
        msg(M_ERR, "YBVPN: failed to send OPENTUN request");
        close(s);
        return -1;
    }

    char dummy = 0;
    struct iovec iov;
    iov.iov_base = &dummy;
    iov.iov_len = 1;

    char cmsg_buf[CMSG_SPACE(sizeof(int))];
    memset(cmsg_buf, 0, sizeof(cmsg_buf));

    struct msghdr msgh;
    memset(&msgh, 0, sizeof(msgh));
    msgh.msg_iov = &iov;
    msgh.msg_iovlen = 1;
    msgh.msg_control = cmsg_buf;
    msgh.msg_controllen = sizeof(cmsg_buf);

    ssize_t n = recvmsg(s, &msgh, 0);
    close(s);
    if (n <= 0)
    {
        msg(M_ERR, "YBVPN: recvmsg failed while waiting for tun-fd");
        return -1;
    }

    struct cmsghdr *cmsg = CMSG_FIRSTHDR(&msgh);
    if (!cmsg || cmsg->cmsg_level != SOL_SOCKET || cmsg->cmsg_type != SCM_RIGHTS)
    {
        msg(M_ERR, "YBVPN: missing SCM_RIGHTS tun-fd control message");
        return -1;
    }

    int tun_fd = -1;
    memcpy(&tun_fd, CMSG_DATA(cmsg), sizeof(int));
    if (tun_fd >= 0)
    {
        fcntl(tun_fd, F_SETFD, FD_CLOEXEC);
        int fl = fcntl(tun_fd, F_GETFL, 0);
        if (fl >= 0)
        {
            fcntl(tun_fd, F_SETFL, fl | O_NONBLOCK);
        }
    }
    msg(M_INFO, "YBVPN: received Android VpnService tun_fd=%d (%s)", tun_fd, local_str);
    return tun_fd;
}
/* === End YoungBoy VPN Android TUN FD Handoff === */
'''


def main() -> None:
    if len(sys.argv) != 2:
        print("Usage: patch_openvpn_android.py <path/to/src/openvpn/tun.c>", file=sys.stderr)
        sys.exit(2)

    tun_c = pathlib.Path(sys.argv[1])
    src = tun_c.read_text(encoding="utf-8")

    if "ybvpn_open_android_tun" in src:
        print("tun.c already patched.")
        return

    anchor_inc = '#include "tun.h"'
    if anchor_inc not in src:
        raise RuntimeError("Could not find #include \"tun.h\" in tun.c")
    src = src.replace(anchor_inc, anchor_inc + "\n" + HELPER_CODE, 1)

    linux_marker = "#elif defined(TARGET_LINUX)"
    pos_linux = src.find(linux_marker)
    if pos_linux < 0:
        raise RuntimeError("Could not find #elif defined(TARGET_LINUX) in tun.c")

    # Find open_tun implementation inside TARGET_LINUX section
    tail = src[pos_linux:]
    m = re.search(
        r"(open_tun\s*\([^)]*struct\s+tuntap\s*\*tt[^)]*\)\s*\{)",
        tail,
        flags=re.MULTILINE,
    )
    if not m:
        raise RuntimeError("Could not locate Linux open_tun(...) inside TARGET_LINUX block")

    inject = (
        "\n    if (getenv(\"YBVPN_CTL_SOCK\"))\n"
        "    {\n"
        "        int ybfd = ybvpn_open_android_tun(tt);\n"
        "        if (ybfd < 0)\n"
        "        {\n"
        "            msg(M_FATAL, \"YBVPN: impossible d'obtenir tun-fd Android\");\n"
        "        }\n"
        "        tt->fd = ybfd;\n"
        "        tt->actual_name = string_alloc(\"tun0\", NULL);\n"
        "        return;\n"
        "    }\n"
    )

    abs_pos = pos_linux + m.end(1)
    src = src[:abs_pos] + inject + src[abs_pos:]
    tun_c.write_text(src, encoding="utf-8")
    print(f"Successfully patched {tun_c}")


if __name__ == "__main__":
    main()
