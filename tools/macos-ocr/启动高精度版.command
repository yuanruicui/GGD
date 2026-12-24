#!/bin/bash
cd "$(dirname "$0")" || exit 1
python3 local_ocr_server.py
if [ $? -ne 0 ]; then
  read -r -p "启动失败，请保留上面的错误信息。按回车关闭…"
fi
