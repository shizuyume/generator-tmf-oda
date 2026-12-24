# Build: docker build -f deploy/Dockerfile -t catalog-portal .
#        … --build-arg BASE_PATH=/catalog/   when the app does not live at the root of its host
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG BASE_PATH=/
ENV BASE_PATH=$BASE_PATH
RUN npm run build \
 && mkdir -p "/out/html$BASE_PATH" && cp -r dist/. "/out/html$BASE_PATH" \
 && sed "s#set \$base /;#set \$base $BASE_PATH;#" deploy/nginx.conf > /out/app.conf

FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY --from=build /out/app.conf /etc/nginx/conf.d/default.conf
COPY --from=build /out/html /usr/share/nginx/html
EXPOSE 8080
