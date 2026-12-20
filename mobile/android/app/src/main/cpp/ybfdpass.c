#include <jni.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <errno.h>

JNIEXPORT jint JNICALL
Java_com_youngboy_vpn_engine_NativeFdBridge_sendFd(
        JNIEnv *env,
        jobject thiz,
        jint sock_fd,
        jint fd_to_pass) {
    (void)env;
    (void)thiz;

    char dummy = 'F';
    struct iovec iov;
    iov.iov_base = &dummy;
    iov.iov_len = 1;

    char cmsg_buf[CMSG_SPACE(sizeof(int))];
    memset(cmsg_buf, 0, sizeof(cmsg_buf));

    struct msghdr msg;
    memset(&msg, 0, sizeof(msg));
    msg.msg_iov = &iov;
    msg.msg_iovlen = 1;
    msg.msg_control = cmsg_buf;
    msg.msg_controllen = sizeof(cmsg_buf);

    struct cmsghdr *cmsg = CMSG_FIRSTHDR(&msg);
    if (!cmsg) return -EINVAL;
    cmsg->cmsg_level = SOL_SOCKET;
    cmsg->cmsg_type = SCM_RIGHTS;
    cmsg->cmsg_len = CMSG_LEN(sizeof(int));

    int pass = (int)fd_to_pass;
    memcpy(CMSG_DATA(cmsg), &pass, sizeof(int));

    ssize_t sent = sendmsg((int)sock_fd, &msg, 0);
    if (sent < 0) {
        return -errno;
    }
    return 0;
}
