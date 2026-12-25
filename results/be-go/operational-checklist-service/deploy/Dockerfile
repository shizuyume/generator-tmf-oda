# Build: docker build -f deploy/Dockerfile -t operational-checklist-service .
FROM golang:1.27.5-alpine AS build
WORKDIR /src
ENV GOTOOLCHAIN=local CGO_ENABLED=0
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -trimpath -ldflags="-s -w" -o /out/operational-checklist-service ./cmd/operational-checklist-service

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/operational-checklist-service /operational-checklist-service
USER nonroot:nonroot
EXPOSE 3720
ENTRYPOINT ["/operational-checklist-service"]
CMD ["serve"]
