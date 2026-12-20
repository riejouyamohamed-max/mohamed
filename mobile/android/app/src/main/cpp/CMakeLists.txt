cmake_minimum_required(VERSION 3.22.1)
project(ybfdpass C)

add_library(ybfdpass SHARED ybfdpass.c)
find_library(log-lib log)
target_link_libraries(ybfdpass ${log-lib})
