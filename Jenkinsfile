pipeline {
    agent any

    stages {
        stage('Checkout SCM') {
            steps {
                git branch: 'main',
                    credentialsId: 'github-pat-uas',
                    url: 'https://github.com/Silviaaa21/uas-rekrutmen-panitia.git'
            }
        }

        stage('Syntax & Integrity Test') {
            steps {
                sh 'python3 -m py_compile backend/*.py'
                sh 'docker compose config -q'
            }
        }

        stage('Build & Scale Deploy') {
            steps {
                sh 'docker compose up -d --build --scale backend=2'
            }
        }

        stage('Health Check Verification') {
            steps {
                sh 'sleep 5'
                sh 'curl -f http://localhost:8080/health'
            }
        }
    }
}