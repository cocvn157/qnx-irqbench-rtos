# QnxIrqBench — QNX Neutrino 8.0 Target Build Makefile
# Supports QNX SDP 8.0 qcc cross-compilation (aarch64le & x86_64) and host C11 syntax verification.

TARGET_BIN   := qnx_irqbench
SRCS         := qnx_irqbench.c
HDRS         := qnx_irqbench.h

QCC          ?= qcc
ARCH         ?= gcc_ntoaarch64le
CFLAGS_QNX   := -V$(ARCH) -std=c11 -O2 -Wall -Wextra -Werror -D_QNX_SOURCE
LDFLAGS_QNX  := -V$(ARCH)

HOST_CC      ?= gcc
CFLAGS_HOST  := -std=c11 -O2 -Wall -Wextra -pedantic

.PHONY: all aarch64 x86_64 host-check clean

all: aarch64

aarch64: $(SRCS) $(HDRS)
	$(QCC) $(CFLAGS_QNX) -o $(TARGET_BIN)_aarch64le $(SRCS) $(LDFLAGS_QNX)

x86_64: $(SRCS) $(HDRS)
	$(QCC) -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra -Werror -D_QNX_SOURCE -o $(TARGET_BIN)_x86_64 $(SRCS) -Vgcc_ntox86_64

host-check: $(SRCS) $(HDRS)
	$(HOST_CC) $(CFLAGS_HOST) -fsyntax-only $(SRCS)

clean:
	rm -f $(TARGET_BIN)_aarch64le $(TARGET_BIN)_x86_64 qnx_irqbench_capture.kev
