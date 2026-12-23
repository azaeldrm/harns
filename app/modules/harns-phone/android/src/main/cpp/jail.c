/*
 * jail <program> [args]: runs a program that can't reach Android's Keystore, nor can anything it starts. The agent's
 * shell runs as harns's own user, so the Keystore would open harns's sealed SSH key for it. The Keystore is only reached
 * over binder, whose every request is an ioctl of type 'b': those fail here with EPERM, and so do ptrace,
 * process_vm_readv and _writev, taking another process's file descriptors, and io_uring. The filter can't be undone.
 *
 * It doesn't cover /proc/<pid>/mem, which is only a file. The kernel refuses that one for a process that isn't dumpable:
 * harns makes itself so (Phone.guardMemory), and so does this program until its filter is in place. Between its start and
 * that first call an agent could still write into it, and get out of the jail.
 */
#include <errno.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <stddef.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <unistd.h>

#define LOAD(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
#define RETURN(what) BPF_STMT(BPF_RET | BPF_K, what)
#define IF(value) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, value, 0, 1)
#define DENY(call) IF(call), RETURN(SECCOMP_RET_ERRNO | EPERM)
#define BINDER_TYPE ('b' << 8)

int main(int argc, char **argv) {
  struct sock_filter filter[] = {
    LOAD(arch),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_AARCH64, 1, 0),
    RETURN(SECCOMP_RET_KILL_PROCESS),
    LOAD(nr),
    DENY(__NR_ptrace),
    DENY(__NR_process_vm_readv),
    DENY(__NR_process_vm_writev),
    DENY(__NR_pidfd_getfd),
    DENY(__NR_io_uring_setup),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_ioctl, 1, 0),
    RETURN(SECCOMP_RET_ALLOW),
    LOAD(args[1]),
    BPF_STMT(BPF_ALU | BPF_AND | BPF_K, 0xff00),
    DENY(BINDER_TYPE),
    RETURN(SECCOMP_RET_ALLOW),
  };
  struct sock_fprog program = { sizeof filter / sizeof *filter, filter };
  if (argc < 2) return 2;
  prctl(PR_SET_DUMPABLE, 0, 0, 0, 0); // until execv, which undoes it for the jailed program
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program)) {
    perror("jail");
    return 126;
  }
  execv(argv[1], argv + 1);
  perror(argv[1]);
  return 127;
}
