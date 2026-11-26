# Student Attendance Management System

A full-stack attendance system for a college: faculty mark attendance per subject
and date, students check their own attendance percentage, and faculty can download
a CSV report. Built as a college training project and designed to deploy on AWS
with five services: **EC2, S3, IAM, VPC and EBS**.

## Features

- **Login with roles** — Faculty and Student accounts (JWT, passwords hashed with bcrypt)
- **Faculty dashboard**
  - Mark attendance (Present / Absent / Late) for a class, subject and date
  - Re-marking the same day updates the record instead of duplicating it
  - Reports table with overall and per-subject percentages, under 75% in red
  - Download the full report as a CSV
- **Student dashboard**
  - Overall and per-subject attendance cards
  - Warning when attendance falls below 75%
  - Recent classes list with status
- **Attendance rule** — Late counts as half a Present:
  `((Present + Late × 0.5) / Total Classes) × 100`

## Tech stack

- **Backend:** Node.js + Express (`server/index.js`), runs on port 5000
- **Frontend:** Plain HTML, CSS and JavaScript (`client/`), no build step —
  served by the same Express server
- **Data:** JSON file store (`data/db.json`, created from `data/seed.json` on first
  run). No database server to install, so the AWS steps work exactly as written.
- **Auth:** `jsonwebtoken` + `bcryptjs`
- **Process manager:** PM2 (keeps the server running on EC2)

## Project structure

```text
student-attendance-system/
├── client/
│   ├── index.html          # Login + faculty dashboard + student dashboard
│   ├── css/style.css
│   └── js/app.js           # Talks to /api/* with the JWT token
├── data/
│   ├── seed.json           # Demo users, students, subjects
│   └── db.json             # Created on first run (git-ignored)
├── server/
│   └── index.js            # Express server: static files + /api/*
├── package.json
└── README.md
```

## API endpoints

| Method | Route                 | Who        | What it does                              |
| ------ | --------------------- | ---------- | ----------------------------------------- |
| POST   | /api/auth/login       | anyone     | Login, returns a JWT token                |
| GET    | /api/me               | logged in  | Current user                              |
| GET    | /api/health           | anyone     | Health check                              |
| GET    | /api/subjects         | logged in  | List of subjects                          |
| GET    | /api/students         | faculty    | Class roster                              |
| GET    | /api/attendance       | faculty    | Records for a subject and date            |
| POST   | /api/attendance       | faculty    | Save attendance for a class               |
| GET    | /api/reports/summary  | faculty    | Per-student percentages                   |
| GET    | /api/reports/export   | faculty    | CSV report download                       |
| GET    | /api/my-attendance    | student    | Own percentages and recent classes        |

## Demo accounts

| Role    | Email                 | Password    |
| ------- | --------------------- | ----------- |
| Faculty | faculty@college.edu   | Faculty@123 |
| Student | student@college.edu   | Student@123 |

The demo data includes 6 students, 3 subjects and 10 days of attendance history,
so the reports show real percentages immediately.

## Run it locally

```bash
npm install
npm start
```

Open http://localhost:5000 in your browser.

## Deploy it on AWS (the 5 services)

1. **IAM** — Create a role `AttendanceAppRole` for EC2 with the
   `AmazonS3ReadOnlyAccess` policy, so the server can read files from S3.
2. **S3** — Create a bucket (e.g. `attendance-reports-<yourname>`, region
   ap-south-1), allow public access, and use it to store the exported
   attendance CSV reports.
3. **VPC** — Create a security group `attendance-web-sg` in the default VPC with
   inbound rules: HTTP 80, Custom TCP 5000 and SSH 22, all from `0.0.0.0/0`.
4. **EC2 + EBS** — Launch an Ubuntu 24.04 `t2.micro` instance named
   `Attendance-Server`, attach the `attendance-web-sg` group, keep the
   default 8 GiB gp3 EBS volume, and attach the `AttendanceAppRole` IAM role.
5. **Connect + run** — Use EC2 Instance Connect, then:

```bash
sudo apt update -y
sudo apt install -y nodejs npm git
sudo npm install -g pm2
git clone https://github.com/<your-username>/student-attendance-system.git
cd student-attendance-system
npm install
pm2 start server/index.js --name "attendance-app"
pm2 save
```

6. **Test it** — Open `http://<EC2-PUBLIC-IP>:5000` in your browser and log in
   with one of the demo accounts above.

## Push it to GitHub

```bash
git init
git add .
git commit -m "Student Attendance Management System for AWS deployment"
git branch -M main
git remote add origin https://github.com/<your-username>/student-attendance-system.git
git push -u origin main
```
