#!/bin/bash

rsync -avz --progress --exclude=".git/" --exclude="*.DS_Store" --delete ./ chroma@31.97.115.79:/var/www/site/
