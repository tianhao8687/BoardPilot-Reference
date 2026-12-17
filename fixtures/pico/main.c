/*
 * BoardPilot K3, separate RP2040 development target. This is a reference probe.
 * UART0 transmits the header and stays idle until a literal 't' is received.
 * Only use with an engineer-approved 0x44 fixture supporting a one-byte read.
 * The return value reports the transaction, not the meaning of the byte.
 */
#include <stdio.h>
#include "pico/stdlib.h"
#include "hardware/i2c.h"
#include "board_config.h"

static const uint8_t addr = 0x44;
int main(void) {
    stdio_init_all();
    uint hz = i2c_init(i2c0, 100000);
    gpio_set_function(SDA_PIN, GPIO_FUNC_I2C);
    gpio_set_function(SCL_PIN, GPIO_FUNC_I2C);
    printf("BP1,READY,I2C0,%u,%u,%u,0x44\n", SDA_PIN, SCL_PIN, hz);
    for (;;) {
        if (getchar_timeout_us(100000) != 't') continue;
        uint8_t value = 0;
        uint64_t start = time_us_64();
        int n = i2c_read_timeout_us(i2c0, addr, &value, 1, false, 10000);
        unsigned elapsed = (unsigned)(time_us_64() - start);
        printf("BP1,%llu,I2C0,%u,%u,%u,0x44,%d,%u,%u\n",
               (unsigned long long)start, SDA_PIN, SCL_PIN, hz, n, elapsed, value);
    }
}
