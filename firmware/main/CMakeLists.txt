idf_component_register(SRCS "main.c" "link.c" "ui.c" "mascot.c" "mic.c"
    # No INCLUDE_DIRS: strings.h has the name of a system header, only #include "strings.h" may find ours.
    REQUIRES json vfs mbedtls esp_timer nvs_flash esp_driver_usb_serial_jtag esp_driver_i2s i2c io_extension rgb_lcd_port touch lvgl_port lvgl
    EMBED_FILES "fonts/Nunito-SemiBold.ttf" "fonts/Nunito-ExtraBold.ttf" "fonts/SourGummy-ExtraBold.ttf"
                "fonts/RubikBubbles-Regular.ttf" "fonts/RubikWetPaint-Regular.ttf" "fonts/RubikBeastly-Ziffern.ttf"
                "fonts/BarlowCondensed-SemiBold.ttf" "fonts/Barlow-Medium.ttf" "fonts/ChakraPetch-SemiBold.ttf"
                "fonts/OrganicsMono-Medium.ttf" "fonts/OrganicsSans-Medium.ttf")

# Only with ORGANICS_EXTRA_LOOKS, see build.sh: looks.h with extra figures instead of the one here.
if(DEFINED ENV{ORGANICS_LOOKS_H})
  target_compile_definitions(${COMPONENT_LIB} PRIVATE "ORGANICS_LOOKS_H=\"$ENV{ORGANICS_LOOKS_H}\"")
endif()

# Only for the test build (./build.sh debug ...): screenshots and simulated taps over USB.
if(DEFINED ENV{ORGANICS_DEBUG})
  target_compile_definitions(${COMPONENT_LIB} PRIVATE ORGANICS_DEBUG=1)
endif()
