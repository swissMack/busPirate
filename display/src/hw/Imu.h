#pragma once

// QMI8658 accelerometer at I2C 0x6B, on the touch bus (SDA 48 / SCL 47,
// the one shared Wire). Readings in g, turned so that ax is the screen's
// up axis when it stands on a long edge (+: rotation 1) and ay its long
// side (+: portrait rotation 0).

namespace imu {

bool begin();  // false: no IMU answered, the screen stays at rotation 1
bool readAccel(float& ax, float& ay, float& az);
bool readRaw(float& x, float& y, float& z);  // chip axes, for checking the mapping

}  // namespace imu
