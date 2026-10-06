# PakCut 🎬

## An Automated AI-Powered Video Editing Tool for Desi Content Creators

PakCut is a Final Year Project (FYP) designed to simplify and automate the video editing process for content creators.

It uses Artificial Intelligence to automate common and time-consuming editing tasks such as generating Roman Urdu captions, removing dead air and filler words, detecting scenes, enhancing audio, and automatically reframing videos.

---

## ✨ Features

### 🔐 Secure Authentication

* User registration and login
* User profile management
* Authentication powered by Supabase

### 📂 Interactive Dashboard

* Clean and modern dark-themed interface
* Upload and manage video projects
* View recent projects

### 📝 AI-Powered Captions

* Generate captions automatically from video speech
* Support for Roman Urdu captions
* Support for English captions
* Designed for Desi and Urdu-English content creators

### 🤖 AI-Powered Video Editing

PakCut provides the following automated video editing features:

* **Dead-Air Removal** — Detects and removes unnecessary silent pauses.
* **Filler-Word Removal** — Detects and removes unnecessary filler words such as "um", "uh", "matlab", "toh", and similar words.
* **Scene Detection** — Detects changes between different scenes and identifies separate video segments.
* **Audio Enhancement** — Improves voice quality and reduces unwanted background noise.
* **Auto Reframe** — Automatically adjusts video framing to keep the main subject properly positioned for different aspect ratios.

### ✂️ Manual Trimming

* Interactive video timeline
* Precise manual trimming
* Allows creators to make additional adjustments after AI editing

---

## 🛠️ Tech Stack

### Frontend

* Next.js
* React
* TypeScript
* Tailwind CSS

### Backend & Authentication

* Supabase

### AI & Video Processing

* Whisper / Faster-Whisper
* FFmpeg
* PyTorch
* Transformers
* OpenCV

### UI

* Custom SVG icons
* CSS
* Glassmorphism effects

---

## 📁 Project Structure

```text
PakCut-FYP/
│
├── frontend/
│   ├── src/
│   ├── public/
│   ├── package.json
│   └── ...
│
├── backend/
│   └── ...
│
└── README.md
```

---

## 🚀 Getting Started

Follow these steps to run PakCut locally.

### Prerequisites

Make sure you have the following installed:

* Node.js v16 or higher
* npm
* Git
* A Supabase project

---

## 📥 Clone the Repository

```bash
git clone https://github.com/AsadUllah-A/PakCut-FYP.git
cd PakCut-FYP
```

---

## 💻 Frontend Setup

Move into the frontend directory:

```bash
cd frontend
```

Install the required dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

The frontend will normally be available at:

```text
http://localhost:3000
```

---

## 🔑 Environment Variables

Create a `.env.local` file inside the `frontend` directory.

Add the required Supabase environment variables:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

Replace the placeholder values with the credentials from your Supabase project.

Do not commit `.env.local` or any other file containing private credentials to GitHub.

---

## 🗄️ Supabase

PakCut uses Supabase for:

* User authentication
* Database management
* User data
* Project-related data

Create a Supabase project and configure the required authentication and database settings before running the application.

---

## 🎯 Project Workflow

The basic PakCut workflow is:

```text
Upload Video
     ↓
Select AI Features
     ↓
AI Video Processing
     ↓
Review Edited Video
     ↓
Manual Adjustments
     ↓
Export Final Video
```

---

## 🎥 Target Users

PakCut is designed primarily for:

* Desi Content Creators
* Influencers
* Podcast Video Creators
* YouTubers
* Social Media Creators
* Brand Promotion Creators and Agencies

---

## 🎓 Final Year Project

**Project Name:** PakCut

**Project Title:**
An Automated AI-Powered Video Editing Tool for Desi Content Creators

**Project Type:** Final Year Project (FYP)

**University:** Riphah International University Islamabad

---

## 👥 Team

* Ahmed Aziz
* Asad Ullah

---

## 📌 Project Status

PakCut is currently under active development as a Final Year Project.

New AI-powered video editing capabilities and improvements are being developed as the project progresses.

---

## 📄 License

This project is developed as an academic Final Year Project.

All rights reserved.
