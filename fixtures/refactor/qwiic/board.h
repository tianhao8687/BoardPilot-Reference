// BoardPilot F103 diagnostic input. Intentionally reversed I2C1 for review.
// Each target selects one set of pins. No flashing or production approval.
#if defined(BP_I2C1)
#define BP_SCL_PIN PB7
#define BP_SDA_PIN PB6
#elif defined(BP_I2C2)
#define BP_SCL_PIN PB10
#define BP_SDA_PIN PB11
#else
#error SELECT_ONE_TARGET
#endif
