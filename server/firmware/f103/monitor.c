/* BoardPilot passive bus monitor, STM32F103C8T6 (LQFP48).
 * Scope: debugger-visible levels and sampled edges. Does not drive the bus.
 * Register map: ST RM0008, GPIO and RCC. Pin mapping: DS5319 Rev 20.
 */
typedef unsigned int u32;
_Static_assert(sizeof(u32)==4, "ARM32 required");
#include "board.h"
enum { PB6=6, PB7=7, PB8=8, PB9=9, PB10=10, PB11=11 };
#define STR1(p) #p
#define STR(p) STR1(p)
#if defined(BP_I2C1) && !defined(BP_I2C2)
#define LABEL "I2C1"
_Static_assert(BP_SCL_PIN==PB6 && BP_SDA_PIN==PB7, "I2C1 default pins conflict with board");
#elif defined(BP_I2C2) && !defined(BP_I2C1)
#define LABEL "I2C2"
_Static_assert(BP_SCL_PIN==PB10 && BP_SDA_PIN==PB11, "I2C2 pins conflict with board");
#else
#error SELECT_ONE_TARGET
#endif
__attribute__((section(".bp_pins"),used))
const char boardpilot_pin_map[]="STM32F103C8T6:" LABEL ":SCL=" STR(BP_SCL_PIN) ":SDA=" STR(BP_SDA_PIN);

#define REG(addr) (*(volatile u32 *)(addr))
#define APB2ENR REG(0x40021018u)
#define GPIOB_IDR REG(0x40010c08u)
struct readings { u32 levels, samples, clock_edges, data_edges, starts, stops; };
volatile struct readings bus;
extern u32 _estack;
static void halt(void){ for(;;) __asm volatile ("wfi"); }
void reset(void){
    /* Reset leaves PB6/7/10/11 as floating inputs. Never write ODR or enable the I2C peripheral. */
    APB2ENR |= 1u << 3;
    (void) APB2ENR;
    bus.samples=bus.clock_edges=bus.data_edges=bus.starts=bus.stops=0;
    const u32 scl=1u << BP_SCL_PIN, sda=1u << BP_SDA_PIN;
    u32 prior=GPIOB_IDR & (scl|sda);
    for(;;){
        u32 v=GPIOB_IDR & (scl|sda);
        u32 changed=prior^v;
        bus.levels=v;
        bus.samples++;
        if(changed&scl) bus.clock_edges++;
        if(changed&sda){
            bus.data_edges++;
            if((v & prior & scl)!=0){
                if(v&sda) bus.stops++;
                else bus.starts++;
            }
        }
        prior=v;
    }
}
typedef void (*handler)(void);
__attribute__((section(".vectors"),used))
const handler vectors[76] = { (handler)&_estack, reset, [2 ... 75]=halt };
