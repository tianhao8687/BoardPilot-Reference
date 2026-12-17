# K3 独立验证目标

适用于 Raspberry Pi Pico，RP2040，Pico SDK 2.2.0。仅验证 I²C0 上 SDA 为 GP8，SCL 为 GP9 的参考工程。练习板并未指定这颗 MCU。请先核对测试夹具、目标器件和原理图。本项目没有传感器协议或完整应用固件，没有自动烧录与现场检测功能。

工程师自行核对目标板硬件、外部上拉及接口电平。UART0 为 SDK 默认的 GP0、GP1。示例使用 0x44 地址的专用夹具，要求支持单字节读取。等待串口输入小写 t 才发起一次读取，返回 1 仅表示收到一字节，数值的物理意义尚未验证。未确认目标前请勿烧录或连接未知设备。

设置 PICO_SDK_PATH 为 SDK 根目录，PATH 包含 GNU Arm Embedded 编译器、CMake 及 Ninja。执行 `cmake -G Ninja -S . -B build -DCMAKE_BUILD_TYPE=Release`，再执行 `cmake --build build --target bp_probe`。本目录中 main.c 与 CMakeLists.txt 为自编验证源，board_config.h 来自应用补丁后的 K3 头文件。

原始串口首行 BP1,READY,I2C0,SDA针号,SCL针号,实际总线设定Hz,0x44。之后每行 BP1,开机后起始时间us,I2C0,SDA针号,SCL针号,实际总线设定Hz,0x44,SDK返回值,耗时us,字节值。SDK 返回值小于 1 时不要采用最后一列。时间来自设备单调计时器，不是绝对时间。
