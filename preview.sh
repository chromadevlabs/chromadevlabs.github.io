#!/bin/bash

PORT=${1:-8000}

open "http://localhost:$PORT" &
livereload -p "$PORT" -t .
