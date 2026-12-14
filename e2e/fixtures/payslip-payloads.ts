// Gerado a partir dos fixtures reais com parsePayslip (payload sanitizado do wizard).
// Não contém nome, matrícula, CNPJ, conta ou número completo de contrato.
export const PAYSLIP_PAYLOADS = {
  "jul2026": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 5929.94,
        "advance": 2501.66,
        "inss": 677.08,
        "irrf": 479.05,
        "payrollLoans": 1147.15,
        "netRealIncome": 3406.06,
        "referenceMonth": "2026-07",
        "referenceLabel": "07/2026",
        "payDate": "2026-07-30",
        "kind": "MONTHLY",
        "isProvisional": false,
        "grossTotal": 6254.14,
        "deductionsTotal": 5349.74,
        "netTotal": 904.4,
        "fgtsMonth": 500.33,
        "fgts13": null,
        "fgtsBase": 6254.14,
        "fgts13Base": null,
        "inssBase": 6254.14,
        "irBase": 5577.06,
        "inssTotal": 677.08,
        "irrfTotal": 479.05,
        "consignadoTotal": 1147.15,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 5929.94,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 324.2,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 1147.15,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "2821",
            "description": "Adiant Quinzenal",
            "amount": 2501.66,
            "quantity": null,
            "kind": "TRANSFER"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Dep. Bradesco",
            "amount": 504.04,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 479.05,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 677.08,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5610",
            "description": "Vale Refeitório",
            "amount": 2.76,
            "quantity": 0.02,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 38,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "908",
            "contractRef": "c40144ecd55a3e2e9",
            "totalAmount": 619.91,
            "discountedAmount": 619.91,
            "outstandingReported": 0
          },
          {
            "bank": "908",
            "contractRef": "cadf6dd29ea63f755",
            "totalAmount": 527.24,
            "discountedAmount": 527.24,
            "outstandingReported": 0
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2026-07-30",
        "description": "0010 Salário Base",
        "amount": 5929.94,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 324.2,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "0240 Desconto eConsignado",
        "amount": 1147.15,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "2821 Adiant Quinzenal",
        "amount": 2501.66,
        "type": "TRANSFER",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "3323 Assist Médica - Dep. Bradesco",
        "amount": 504.04,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "5500 IR Retido",
        "amount": 479.05,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "5560 INSS",
        "amount": 677.08,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "5610 Vale Refeitório",
        "amount": 2.76,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-07-30",
        "description": "5616 Vale Alimentação",
        "amount": 38,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  },
  "nov2026": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 5929.94,
        "advance": 2501.66,
        "inss": 677.08,
        "irrf": 479.05,
        "payrollLoans": 637.15,
        "netRealIncome": 3818.82,
        "referenceMonth": "2026-11",
        "referenceLabel": "11/2026",
        "payDate": "2026-11-30",
        "kind": "MONTHLY",
        "isProvisional": false,
        "grossTotal": 6254.14,
        "deductionsTotal": 4936.98,
        "netTotal": 1317.16,
        "fgtsMonth": 500.33,
        "fgts13": 250.16,
        "fgtsBase": 6254.14,
        "fgts13Base": 3127.07,
        "inssBase": 6254.14,
        "irBase": 5577.06,
        "inssTotal": 677.08,
        "irrfTotal": 479.05,
        "consignadoTotal": 637.15,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 5929.94,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 324.2,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 637.15,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "2821",
            "description": "Adiant Quinzenal",
            "amount": 2501.66,
            "quantity": null,
            "kind": "TRANSFER"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Dep. Bradesco",
            "amount": 533.69,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "3540",
            "description": "Co-Partic Bradesco",
            "amount": 67.59,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 479.05,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 677.08,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5610",
            "description": "Vale Refeitório",
            "amount": 2.76,
            "quantity": 0.02,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 38,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "341",
            "contractRef": "c4aa1b03ac6ccbcd6",
            "totalAmount": 637.15,
            "discountedAmount": 637.15,
            "outstandingReported": 0
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2026-11-30",
        "description": "0010 Salário Base",
        "amount": 5929.94,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 324.2,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "0240 Desconto eConsignado",
        "amount": 637.15,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "2821 Adiant Quinzenal",
        "amount": 2501.66,
        "type": "TRANSFER",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "3323 Assist Médica - Dep. Bradesco",
        "amount": 533.69,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "3540 Co-Partic Bradesco",
        "amount": 67.59,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "5500 IR Retido",
        "amount": 479.05,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "5560 INSS",
        "amount": 677.08,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "5610 Vale Refeitório",
        "amount": 2.76,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-11-30",
        "description": "5616 Vale Alimentação",
        "amount": 38,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  },
  "dez2026Provisional": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 5929.94,
        "advance": null,
        "inss": 677.08,
        "irrf": 479.05,
        "payrollLoans": 637.15,
        "netRealIncome": 3889.17,
        "referenceMonth": "2026-12",
        "referenceLabel": "12/2026",
        "payDate": "2026-12-30",
        "kind": "MONTHLY",
        "isProvisional": true,
        "grossTotal": 6254.14,
        "deductionsTotal": 2364.97,
        "netTotal": 3889.17,
        "fgtsMonth": 500.33,
        "fgts13": null,
        "fgtsBase": 6254.14,
        "fgts13Base": null,
        "inssBase": 6254.14,
        "irBase": 5577.06,
        "inssTotal": 677.08,
        "irrfTotal": 479.05,
        "consignadoTotal": 637.15,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 5929.94,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 324.2,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 637.15,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Dep. Bradesco",
            "amount": 533.69,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 479.05,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 677.08,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 38,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "341",
            "contractRef": "c4aa1b03ac6ccbcd6",
            "totalAmount": 637.15,
            "discountedAmount": 637.15,
            "outstandingReported": 0
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2026-12-30",
        "description": "0010 Salário Base",
        "amount": 5929.94,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 324.2,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "0240 Desconto eConsignado",
        "amount": 637.15,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "3323 Assist Médica - Dep. Bradesco",
        "amount": 533.69,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "5500 IR Retido",
        "amount": 479.05,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "5560 INSS",
        "amount": 677.08,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "5616 Vale Alimentação",
        "amount": 38,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  },
  "dez2026Definitive": {
    "source": "PDF",
    "documentType": "PAYSLIP",
    "metadata": {
      "payslip": {
        "baseSalary": 5929.94,
        "advance": 2501.66,
        "inss": 677.08,
        "irrf": 479.05,
        "payrollLoans": 637.15,
        "netRealIncome": 3861.17,
        "referenceMonth": "2026-12",
        "referenceLabel": "12/2026",
        "payDate": "2026-12-30",
        "kind": "MONTHLY",
        "isProvisional": false,
        "grossTotal": 6254.14,
        "deductionsTotal": 4894.63,
        "netTotal": 1359.51,
        "fgtsMonth": 500.33,
        "fgts13": null,
        "fgtsBase": null,
        "fgts13Base": null,
        "inssBase": 6254.14,
        "irBase": 5577.06,
        "inssTotal": 677.08,
        "irrfTotal": 479.05,
        "consignadoTotal": 637.15,
        "items": [
          {
            "code": "0010",
            "description": "Salário Base",
            "amount": 5929.94,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "1806",
            "description": "Adic Insalubridade Médio",
            "amount": 324.2,
            "quantity": 200,
            "kind": "EARNING"
          },
          {
            "code": "0240",
            "description": "Desconto eConsignado",
            "amount": 637.15,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "2821",
            "description": "Adiant Quinzenal",
            "amount": 2501.66,
            "quantity": null,
            "kind": "TRANSFER"
          },
          {
            "code": "3323",
            "description": "Assist Médica - Dep. Bradesco",
            "amount": 533.69,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "3540",
            "description": "Co-Partic Bradesco",
            "amount": 28,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5500",
            "description": "IR Retido",
            "amount": 479.05,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5560",
            "description": "INSS",
            "amount": 677.08,
            "quantity": null,
            "kind": "DEDUCTION"
          },
          {
            "code": "5616",
            "description": "Vale Alimentação",
            "amount": 38,
            "quantity": null,
            "kind": "DEDUCTION"
          }
        ],
        "loans": [
          {
            "bank": "341",
            "contractRef": "c4aa1b03ac6ccbcd6",
            "totalAmount": 637.15,
            "discountedAmount": 637.15,
            "outstandingReported": 0
          }
        ]
      }
    },
    "rows": [
      {
        "date": "2026-12-30",
        "description": "0010 Salário Base",
        "amount": 5929.94,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "1806 Adic Insalubridade Médio",
        "amount": 324.2,
        "type": "INCOME",
        "categorySlug": "salario",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "0240 Desconto eConsignado",
        "amount": 637.15,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "2821 Adiant Quinzenal",
        "amount": 2501.66,
        "type": "TRANSFER",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "3323 Assist Médica - Dep. Bradesco",
        "amount": 533.69,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "3540 Co-Partic Bradesco",
        "amount": 28,
        "type": "EXPENSE",
        "categorySlug": "saude-farmacia",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "5500 IR Retido",
        "amount": 479.05,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "5560 INSS",
        "amount": 677.08,
        "type": "EXPENSE",
        "categorySlug": "seguros-taxas-assinaturas",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      },
      {
        "date": "2026-12-30",
        "description": "5616 Vale Alimentação",
        "amount": 38,
        "type": "EXPENSE",
        "categorySlug": "alimentacao",
        "isReimbursable": false,
        "paymentMethod": "PAYROLL",
        "reconciliationKind": null,
        "source": "PDF"
      }
    ]
  }
} as const;
